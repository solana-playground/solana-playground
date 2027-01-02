import type {
  AllPartial,
  Disposable,
  Promisable,
  KeyOf,
  SyncOrAsync,
  Arrayable,
  ValueOf,
  OrString,
  Accessor,
} from "./types";

export class PgCommon {
  /**
   * @param ms amount of time to sleep in ms
   * @param abortController abort controller for cancelling
   * @returns a promise that will resolve after specified ms
   */
  static async sleep(ms: number, abortController?: AbortController) {
    return new Promise<void>((res, rej) => {
      if (!abortController) return setTimeout(res, ms);

      if (abortController.signal.aborted) {
        return rej(new DOMException("Aborted", "AbortError"));
      }

      const id = setTimeout(() => {
        abortController.signal.removeEventListener("abort", onAbort);
        res();
      }, ms);

      const onAbort = () => {
        clearTimeout(id);
        rej(new DOMException("Aborted", "AbortError"));
      };

      abortController.signal.addEventListener("abort", onAbort, { once: true });
    });
  }

  /**
   * Wait at least `ms` amount of milliseconds before resolving.
   *
   * @param promisable either `Promise` or a function that returns a `Promise`
   * @returns the result of the promise parameter
   */
  static async transition<R>(promisable: Promisable<R>, ms: number = 300) {
    if ((promisable as () => SyncOrAsync<R>)?.call) {
      promisable = (promisable as () => SyncOrAsync<R>)();
    }

    const result = (await Promise.allSettled([this.sleep(ms), promisable]))[1];
    if (result.status === "fulfilled") {
      return result.value as Promise<Awaited<R>>;
    }

    throw new Error(result.reason?.message);
  }

  /**
   * Wait at least `ms` amount of milliseconds before timing out.
   *
   * @param promisable either `Promise` or a function that returns a `Promise`
   * @throws on timeout
   * @returns the result of the promise parameter
   */
  static async timeout<R>(promisable: Promisable<R>, ms: number) {
    if ((promisable as () => SyncOrAsync<R>)?.call) {
      promisable = (promisable as () => SyncOrAsync<R>)();
    }

    return (await Promise.race([
      new Promise((_, rej) => this.sleep(ms).then(() => rej("Timed out"))),
      promisable,
    ])) as Awaited<R>;
  }

  /**
   * Try the given callback until success.
   *
   * @param cb callback function to try
   * @param tryInterval try interval in milliseconds
   * @returns the return value of the callback
   */
  static async tryUntilSuccess<T>(
    cb: () => SyncOrAsync<T>,
    tryInterval: number
  ): Promise<T> {
    let returnValue: T;
    while (1) {
      const start = performance.now();
      try {
        returnValue = await this.timeout(cb, tryInterval);
        break;
      } catch {
        const remaining = tryInterval - (performance.now() - start);
        if (remaining > 0) await this.sleep(remaining);
      }
    }

    return returnValue!;
  }

  /**
   * Debounce the given callback.
   *
   * @param cb callback to debounce
   * @param opts -
   * - `delay`: how long to wait before running the callback
   * - `sharedTimeout`: shared timeout object
   */
  static debounce(
    cb: (...args: any[]) => unknown,
    opts?: { delay?: number; sharedTimeout?: { id?: NodeJS.Timeout } }
  ) {
    const { delay, sharedTimeout } = PgCommon.setDefault(opts, {
      delay: 0,
      sharedTimeout: {},
    });

    return (...args: unknown[]) => {
      if (sharedTimeout.id) clearTimeout(sharedTimeout.id);
      sharedTimeout.id = setTimeout(() => cb(...args), delay);
    };
  }

  /**
   * Throttle the given callback.
   *
   * @param cb callback function to run
   * @param ms amount of delay in milliseconds
   * @returns the wrapped callback function
   */
  static throttle<T extends unknown[]>(
    cb: (...args: T) => void,
    ms: number = 100
  ) {
    let timeoutId: NodeJS.Timeout;
    let last = Date.now();
    let isInitial = true;

    return (...args: T) => {
      const now = Date.now();
      if (isInitial) {
        cb(...args);
        isInitial = false;
        return;
      }

      if (now < last + ms) {
        clearTimeout(timeoutId);
        timeoutId = setTimeout(() => cb(...args), ms);
      } else {
        cb(...args);
        last = now;
      }
    };
  }

  /**
   * Execute the given callback sequentially i.e. in order.
   *
   * This is particularly useful when the desired behavior of an `onChange`
   * event is to execute its callback in order.
   *
   * @param cb callback to run
   * @returns the wrapped callback function
   */
  static executeSequential(cb: (...args: unknown[]) => SyncOrAsync) {
    type Callback = typeof cb;

    const queue: Parameters<Callback>[] = [];
    let isExecuting = false;

    const execute = async () => {
      if (isExecuting) return;

      isExecuting = true;

      while (queue.length) {
        const args = queue.shift()!;
        await cb(...args);
      }

      isExecuting = false;
    };

    return async (...args: Parameters<Callback>) => {
      queue.push(args);
      execute();
    };
  }

  /**
   * Call the value and return it if the input is a function or simply return
   * the given value.
   *
   * @param maybeFn value to check
   * @param args function arguments (unused for non-functions)
   * @returns either the given value or the called value if it's a function
   */
  static callIfNeeded<T>(
    maybeFn: T,
    ...args: T extends (...args: infer A) => any ? A : never[]
  ): T extends (...args: any[]) => infer R ? R : T {
    if (typeof maybeFn === "function") return maybeFn(...args);
    return maybeFn as any;
  }

  /**
   * Try calling the callback and return `undefined` on error.
   *
   * This is useful for avoiding nesting via `try-catch`. For example, this:
   *
   * ```ts
   * let value;
   * try {
   *   value = getValue();
   * } catch {
   *   return;
   * }
   * ```
   *
   * can be written as:
   *
   * ```ts
   * const value = PgCommon.tryCall(getValue);
   * if (!value) return;
   * ```
   *
   * This is better because it avoids nesting and leaving `value` mutable.
   *
   * @param cb callback to call
   * @returns the return value of the callback or `undefined` on error
   */
  static tryCall<R>(
    cb: (...args: any[]) => Exclude<R, undefined>
  ): R | undefined {
    try {
      return cb();
    } catch {
      return;
    }
  }

  /**
   * Fetch the response from the given URL and return the text response.
   *
   * @param url URL
   * @returns the text response
   */
  static async fetchText(url: string) {
    const response = await fetch(url);
    return (await response.text()) as string;
  }

  /**
   * Fetch the response from the given URL and return the JSON response.
   *
   * @param url URL
   * @returns the JSON response
   */
  static async fetchJson<T = any>(url: string) {
    const response = await fetch(url);
    return (await response.json()) as T;
  }

  /**
   * Open an URL in a new tab.
   *
   * @param url URL to open
   */
  static openUrl(url: string) {
    window.open(url, "_blank", "noopener noreferrer");
  }

  /**
   * @returns whether the given values are equal
   */
  static isEqual(value1: any, value2: any) {
    if (typeof value1 !== typeof value2) return false;

    switch (typeof value1) {
      // Default comparison
      case "boolean":
      case "number":
      case "string":
      case "undefined":
        return value1 === value2;

      // String comparison
      case "bigint":
      case "function":
      case "symbol":
        return value1.toString() === value2.toString();

      // Object keys comparison
      case "object":
        // `typeof null === "object"` -> true
        if (value1 === value2) return true;
        if (value1 === null || value2 === null) return false;

        // Compare key lengths
        if (Object.keys(value1).length !== Object.keys(value2).length) {
          return false;
        }

        // Compare key values
        for (const key in value1) {
          if (!PgCommon.isEqual(value1[key], value2[key])) return false;
        }

        return true;
    }
  }

  /**
   * Get whether the colors are the same. Useful when comparing colors with different
   * color formats(rgb, hex...).
   *
   * @returns whether the given colors are equal
   */
  static isColorsEqual(color1: string, color2: string) {
    // Won't be reading frequently, but it gives a warning on the 2nd read.
    // Warning: Canvas2D: Multiple readback operations using getImageData are
    // faster with the willReadFrequently attribute set to true.
    const ctx = document
      .createElement("canvas")
      .getContext("2d", { willReadFrequently: true })!;

    // Fill color1
    ctx.fillStyle = color1;
    const bg1Args: [number, number, number, number] = [0, 0, 1, 1];
    ctx.fillRect(...bg1Args);

    // Fill color2
    ctx.fillStyle = color2;
    const bg2Args: [number, number, number, number] = [1, 1, 1, 1];
    ctx.fillRect(...bg2Args);

    return PgCommon.isEqual(
      ctx.getImageData(...bg1Args).data,
      ctx.getImageData(...bg2Args).data
    );
  }

  /**
   * Set the default value for the given object.
   *
   * NOTE: This method mutates the given object in place.
   */
  static setDefault<T, D extends AllPartial<T>>(value: T, defaultValue: D) {
    value ??= {} as T;
    for (const property in defaultValue) {
      type K = KeyOf<T>;
      const result = defaultValue[property] as AllPartial<T[K]>;
      value[property as K] ??= result as T[K];
    }

    return value as NonNullable<T & D>;
  }

  /**
   * Convert the given input to an array when the input is not an array.
   *
   * @param arrayable input to convert to array to
   * @returns the array result
   */
  static toArray<T>(arrayable: Arrayable<T>) {
    return Array.isArray(arrayable) ? arrayable : [arrayable];
  }

  /**
   * Convert the given array to an array with unique elements(set).
   *
   * This method doesn't mutate the given array and returns a new array instead.
   *
   * @param array array to convert
   * @returns an array with only the unique elements
   */
  static toUniqueArray<A extends unknown[]>(array: A) {
    return [...new Set(array)] as A;
  }

  /**
   * Split the given array at the given index.
   *
   * # Ranges
   *
   * - First array: `[0, index)`
   * - Second array: `[index, len)`
   *
   * # Example
   *
   * ```ts
   * const result = PgCommon.splitAtIndex(["a", "b", "c"], 1);
   * // [["a"], ["b", "c"]]
   * ```
   *
   * @param array array to split
   * @param index split index
   * @returns the splitted 2 arrays
   */
  static splitAtIndex<A extends unknown[]>(array: A, index: number) {
    return [array.slice(0, index), array.slice(index)] as [A, A];
  }

  /**
   * Filter the array but also return the remaining array.
   *
   * @param array array to filter
   * @param predicate callback function for each of the array elements
   * @returns a tuple of `[filtered, remaining]`
   */
  static filterWithRemaining<T>(
    array: T[],
    predicate: (value: T, index: number) => unknown
  ) {
    return array.reduce(
      (acc, cur, i) => {
        const filterIndex = predicate(cur, i) ? 0 : 1;
        acc[filterIndex].push(cur);
        return acc;
      },
      [[], []] as [T[], T[]]
    );
  }

  /**
   * Split the array to chunks based on the given length.
   *
   * @param array array to split to chunks
   * @param len chunk length
   * @returns the array chunks
   */
  static chunks<T>(array: T[], len: number) {
    return array.reduce((acc, el, i) => {
      const chunkIndex = Math.floor(i / len);
      acc[chunkIndex] ??= [];
      acc[chunkIndex].push(el);
      return acc;
    }, [] as T[][]);
  }

  /**
   * Access the property value from `.` separated input.
   *
   * @param obj object to get the property value of
   * @param accessor property accessor
   */
  static getValue(obj: Record<string, any>, accessor: Accessor) {
    return PgCommon.normalizeAccessor(accessor).reduce(
      (acc, cur) => acc[cur],
      obj
    );
  }

  /**
   * Set object property values from `.` separated input.
   *
   * @param obj object
   * @param accessor property accessor
   * @param value new value to set
   */
  static setValue(obj: Record<string, any>, accessor: Accessor, value: any) {
    accessor = PgCommon.normalizeAccessor(accessor);
    if (!accessor.length) throw new Error("Accessor cannot be empty empty");

    const parent = PgCommon.getValue(obj, accessor.slice(0, -1));
    const lastProp = accessor.at(-1)!;
    parent[lastProp] = value;
  }

  /**
   * Normalize the accessor i.e. convert the `string` inputs to an array.
   *
   * @param accessor property accessor
   * @returns the normalized accessor (array)
   */
  static normalizeAccessor(accessor: Accessor) {
    return typeof accessor === "string" ? accessor.split(".") : accessor;
  }

  /**
   * Get the keys of an object with better types rather than `string[]`.
   *
   * @param obj object
   * @returns the object keys as an array
   */
  static keys<T extends Record<string, unknown>>(obj: T) {
    return Object.keys(obj) as Array<KeyOf<T>>;
  }

  /**
   * Get the entries of an object with better types rather than `Array<[string, T]`.
   *
   * @param obj object
   * @returns the object entries as an array of [key, value] tuples
   */
  static entries<T extends Record<string, unknown>>(obj: T) {
    return Object.entries(obj) as Array<[KeyOf<T>, ValueOf<T>]>;
  }

  /**
   * Index into an object with proper types.
   *
   * TypeScript does not allow `obj[key]` if `key` is not guaranteed to be
   * an actual property of the `obj`. A common workaround for this issue is to
   * cast the `key` type like `obj[key as keyof typeof obj]`. However, this
   * means the type of the resulting value will not include `undefined` unless
   * the property values of the object also includes it.
   *
   * # Example
   *
   * If it's a known property, it will have the type of the object values type
   * without `undefined`:
   *
   * ```ts
   * const age = this.indexInto({ age: 42 }, "age");
   * // value: `42`, type: `number`
   * ```
   *
   * If the value is unknown, rather than resulting in an error, the type
   * will include `undefined`:
   *
   * ```ts
   * const age = this.indexInto({ age: 42 }, "no");
   * // value: `undefined`, type: `number | undefined`
   * ```
   *
   * @param obj object
   * @param key potential key of the object
   * @returns the indexed value with proper types
   */
  static indexInto<
    T extends Record<string, unknown>,
    K extends OrString<keyof T>
  >(obj: T, key: K) {
    return obj[key] as K extends keyof T ? T[K] : ValueOf<T> | undefined;
  }

  /**
   * @returns the JS number(only use it if you are certain this won't overflow)
   */
  static bigintToInt<T extends bigint | undefined>(bigint: T) {
    return (
      bigint?.toString() ? +bigint.toString() : undefined
    ) as T extends bigint ? number : undefined;
  }

  /**
   * Get the current UNIX timestamp in seconds.
   *
   * @returns the current UNIX timestamp (in seconds)
   */
  static getUnixTimestamp() {
    return Math.floor(Date.now() / 1000);
  }

  /**
   * Create a timer to measure the elapsed duration in seconds.
   *
   * @returns the timer
   */
  static measureDuration() {
    // TODO: Support `start`, `pause`, `stop` and `reset`?
    const start = performance.now();
    return { measure: () => (performance.now() - start) / 1000 };
  }

  /**
   * Convert UNIX timestamp to human readable date time.
   *
   * @param unixTs UNIX timestamp in seconds
   * @param opts date format options
   * @returns formatted date string
   */
  static formatUnixTimestamp(
    unixTs: number,
    opts?: {
      locale: string;
    } & Pick<Intl.DateTimeFormatOptions, "dateStyle" | "timeStyle" | "timeZone">
  ) {
    return new Intl.DateTimeFormat(opts?.locale ?? "en-US", {
      dateStyle: opts?.dateStyle ?? "full",
      timeStyle: opts?.timeStyle ?? "long",
      timeZone: opts?.timeZone ?? "UTC",
    }).format(unixTs * 1e3);
  }

  /**
   * Convert seconds to human readable string output.
   *
   * @param secs duration in seconds
   * @param opts options:
   * - `shorten`: shorten the output to show only the highest duration kind
   * @returns a formatted human-readable time
   */
  static formatSeconds(secs: number, opts?: { shorten?: boolean }) {
    const durations = [
      ["d", Math.floor(secs / (60 * 60 * 24))],
      ["h", Math.floor((secs % (60 * 60 * 24)) / (60 * 60))],
      ["m", Math.floor((secs % (60 * 60)) / 60)],
      ["s", secs < 60 ? (secs % 60).toFixed(2) : Math.floor(secs % 60)],
    ];

    const parts = [];
    for (const [abbr, dur] of durations) {
      if (!dur) continue;
      parts.push(`${dur}${abbr}`);
      if (opts?.shorten) break;
    }

    return parts.join(" ") || "0s";
  }

  /**
   * Get the previously saved value or create if it doesn't exist in cache.
   *
   * @param obj object to save the cache to
   * @param key cache key
   * @param getData callback to get the data
   * @param duration cache invalidation duration
   * @param force whether to force invalidate the cache
   * @returns
   */
  static async getCachedValue<R>(
    obj: any,
    key: string,
    getData: () => SyncOrAsync<R>,
    duration: number,
    force?: boolean
  ) {
    switch (typeof obj) {
      case "object":
      case "function": // Classes are functions
        break;

      default:
        throw new Error(`Received non-object: ${obj}`);
    }
    if (typeof obj !== "object") key = "_cached" + PgCommon.toCamelCase(key);
    const timestamp = PgCommon.getUnixTimestamp();

    if (force || !obj[key] || timestamp > obj[key].timestamp + duration) {
      obj[key] = { data: await getData(), timestamp };
    }

    return obj[key].data as R;
  }

  /**
   * Encode the given content to data URL.
   *
   * @param content content to encode
   * @returns the encoded data URL
   */
  static getDataUrl(content: string | object) {
    if (content instanceof Buffer) {
      return `data:text/plain;base64,${content.toString("base64")}`;
    }
    if (content instanceof Blob) {
      return URL.createObjectURL(content);
    }

    if (typeof content !== "string") {
      content = JSON.stringify(content);
    }

    return "data:text/json;charset=utf-8," + encodeURIComponent(content);
  }

  /**
   * Get the operating system of the user.
   *
   * @returns the operating system of the user
   */
  static getOs() {
    const userAgent = navigator.userAgent.toLowerCase();
    if (userAgent.includes("win")) return "Windows";
    if (userAgent.includes("mac")) return "MacOS";
    if (userAgent.includes("linux")) return "Linux";
  }

  /**
   * Change `Ctrl` to `Cmd` if the OS is Mac.
   *
   * @param keybind keybind text
   * @returns the correct text based on OS
   */
  static getKeybindTextOs(keybind: string) {
    if (this.getOs() === "MacOS") keybind = keybind.replace("Ctrl", "Cmd");
    return keybind;
  }

  /**
   * Get the user's browser name.
   *
   * @returns the browser name
   */
  static getBrowser() {
    if ((navigator as any).brave) return "Brave";
    if (navigator.userAgent.includes("Chrome")) return "Chrome";
    if (navigator.userAgent.includes("Firefox")) return "Firefox";
  }

  /**
   * Convert the given CSS unit to pixels.
   *
   * @param unit CSS unit
   * @returns the pixel value
   */
  static toPx(unit: string) {
    const el = document.createElement("div");
    el.style.width = unit;
    el.style.zIndex = "-1";
    el.style.opacity = "0";
    el.style.pointerEvents = "none";

    document.body.appendChild(el);
    const px = el.getBoundingClientRect().width;
    document.body.removeChild(el);

    return px;
  }

  /**
   * @returns true if the pressed key is `Ctrl` or `Cmd`
   */
  static isKeyCtrlOrCmd(ev: KeyboardEvent) {
    return ev.ctrlKey || ev.metaKey;
  }

  /**
   * @returns whether the given string is parsable to an integer
   */
  static isInt(str: string) {
    const intRegex = /^-?\d+$/;
    if (!intRegex.test(str)) return false;

    const int = parseInt(str, 10);
    return parseFloat(str) === int && !isNaN(int);
  }

  /**
   * @returns whether the given string is parsable to a float
   */
  static isFloat(str: string) {
    const floatRegex = /^-?\d+(?:[.,]\d*?)?$/;
    if (!floatRegex.test(str)) return false;

    const float = parseFloat(str);
    return !isNaN(float);
  }

  /**
   * @returns whether the given string is parsable to a hexadecimal
   */
  static isHex(str: string) {
    const hexRegex = /(0x)?[\da-f]+/i;
    const result = hexRegex.exec(str);
    if (!result) return false;

    return result[0] === str;
  }

  /**
   * @returns whether the given string is parsable to a public key
   */
  static isPk(str: string) {
    // Intentionally not using `web3.PublicKey` to not load `web3.js` at the
    // start of the app

    // Public key length is 43 or 44
    if (!(str.length === 43 || str.length === 44)) return false;

    // Exclude 0, l, I, O
    const base58Regex = /[1-9a-km-zA-HJ-PQ-Z]+/;
    const result = base58Regex.exec(str);
    if (!result) return false;

    return result[0] === str;
  }

  /**
   * @returns whether the given string is parsable to a URL
   */
  static isUrl(str: string) {
    try {
      new URL(str);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Get whether the given value is non-nullish i.e. **not** `null` or
   * `undefined`.
   *
   * @param value value to check
   * @returns whether the given value is non-nullish
   */
  static isNonNullish<T>(value: T): value is NonNullable<T> {
    return value !== null && value !== undefined;
  }

  /**
   * Get whether the given value is an asynchronous function.
   *
   * @param value value to check
   * @returns whether the given value is an asynchronous function
   */
  static isAsyncFunction(value: any): value is () => Promise<unknown> {
    return value?.constructor?.name === "AsyncFunction";
  }

  /**
   * Generate a random integer in the range of [`min`, `max`].
   *
   * @param min minimum(inclusive)
   * @param max maximum(inclusive)
   * @returns a random integer between the specified range
   */
  static generateRandomInt(min: number, max: number) {
    return Math.floor(Math.random() * (max - min + 1) + min);
  }

  /**
   * Generate a random bigint in the range of [`min`, `max`].
   *
   * @param min minimum(inclusive)
   * @param max maximum(inclusive)
   * @returns a random bigint between the specified range
   */
  static generateRandomBigInt(min: bigint, max: bigint) {
    return (
      new Uint8Array(new BigUint64Array([max - min]).buffer).reduce(
        (acc, cur, i) => {
          if (!cur) return acc;
          return (
            acc +
            BigInt(PgCommon.generateRandomInt(0, cur)) *
              BigInt(2) ** BigInt(8 * i)
          );
        },
        0n
      ) + min
    );
  }

  /**
   * Convert the given string to camelCase.
   *
   * NOTE: This uses the same implementation as Anchor.
   *
   * @returns camelCase converted version of the string input
   */
  static toCamelCase(str: string) {
    if (!str) return str;

    const spaced = str
      .replace(/[^A-Za-z0-9]+/g, " ")
      .replace(/([a-z][\d]*)([A-Z])/g, "$1 $2")
      .replace(/([A-Z][A-Z\d]*)([A-Z][a-z])/g, "$1 $2")
      .trim();
    if (!spaced) return "";

    return spaced
      .split(/\s+/)
      .map((word, i) =>
        i === 0
          ? word.toLowerCase()
          : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
      )
      .join("");
  }

  /**
   * Convert the given string to snake_case.
   *
   * @returns snake_case converted version of the string
   */
  static toSnakeCase(str: string) {
    return PgCommon.toKebabFromTitle(str).replaceAll("-", "_");
  }

  /**
   * @returns kebab-case converted version of the Title Case string
   */
  static toKebabFromTitle(str: string) {
    str = str
      .split(" ")
      .map((w) => w.toLowerCase())
      .join("-")
      .replaceAll(/\W/g, (match) => (match === "-" ? match : ""))
      .replaceAll("--", "-");
    if (str.startsWith("-")) str = str.substring(1);
    if (str.endsWith("-")) str = str.substring(0, str.length - 1);
    return str;
  }

  /**
   * @returns kebab-case converted version of the camelCase string
   */
  static toKebabFromCamel(str: string) {
    const kebab = [];
    for (const letter of str) {
      if (letter === letter.toUpperCase()) {
        kebab.push("-" + letter.toLowerCase());
      } else {
        kebab.push(letter);
      }
    }

    return kebab.reduce((acc, letter) => acc + letter);
  }

  /**
   * @returns kebab-case converted version of the snake_case string
   */
  static toKebabFromSnake(str: string) {
    return str.replaceAll("_", "-");
  }

  /**
   * @returns Title Case converted version of the kebab-case string
   */
  static toTitleFromKebab(str: string) {
    return (
      str[0].toUpperCase() +
      str.slice(1).replace(/-\w/g, (match) => " " + match[1].toUpperCase())
    );
  }

  /**
   * @returns Title Case converted version of the camelCase string
   */
  static toTitleFromCamel(str: string) {
    return PgCommon.toTitleFromKebab(PgCommon.toKebabFromCamel(str));
  }

  /**
   * @returns Title Case converted version of the snake_case string
   */
  static toTitleFromSnake(str: string) {
    return PgCommon.toTitleFromKebab(PgCommon.toKebabFromSnake(str));
  }

  /**
   * @returns PascalCase converted version of the Title Case string
   */
  static toPascalFromTitle(str: string) {
    return str.replaceAll(" ", "");
  }

  /**
   * @returns PascalCase converted version of the kebab-case string
   */
  static toPascalFromKebab(str: string) {
    return PgCommon.capitalize(str).replace(/-\w/g, (match) => {
      return match[1].toUpperCase();
    });
  }

  /**
   * @returns PascalCase converted version of the snake_case string
   */
  static toPascalFromSnake(str: string) {
    return PgCommon.toPascalFromKebab(PgCommon.toKebabFromSnake(str));
  }

  /**
   * @returns the string with its first letter uppercased
   */
  static capitalize(str: string) {
    switch (str.length) {
      case 0:
        return str;
      case 1:
        return str.toUpperCase();
      default:
        return str[0].toUpperCase() + str.slice(1);
    }
  }

  /**
   * Parse as Semantic Version (SemVer).
   *
   * This does not accept version ranges.
   *
   * @param version version to parse
   */
  static parseVersion(version: string) {
    // `version.split(".", 3)` truncates potential `.`s inside the `pre` part
    const parts = /^(\d+)\.(\d+)\.(\d+)(?:-(.*))?$/.exec(version);
    if (!parts) throw new Error(`Invalid version: ${version}`);

    const [, major, minor, patch] = parts;
    const pre = parts.at(-1); // to make it type optional
    if (pre === "") throw new Error("Pre-version cannot be empty");

    const toInt = (s: string) => {
      if (PgCommon.isInt(s)) return parseInt(s);
      throw new Error(`Invalid value: ${s} (version: ${version})`);
    };

    return {
      major: toInt(major),
      minor: toInt(minor),
      patch: toInt(patch),
      pre,
    };
  }

  /**
   * Compare two SemVer strings.
   *
   * This function can be used with {@link Array.sort} to sort versions from
   * lowest (oldest) to the highest (newest).
   *
   * @param a first version
   * @param b second version
   * @throws if any of the given versions are invalid
   * @returns the comparison result
   */
  static compareVersion(a: string, b: string) {
    const x = PgCommon.parseVersion(a);
    const y = PgCommon.parseVersion(b);

    const comparePrelease = (first: string, second: string) => {
      const left = first.split(".");
      const right = second.split(".");
      for (let i = 0; i < Math.min(left.length, right.length); i++) {
        const a = left[i];
        const b = right[i];
        if (a === b) continue;

        const aNumeric = /^\d+$/.test(a);
        const bNumeric = /^\d+$/.test(b);
        if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
        // Compare digit counts first to avoid losing precision for large numbers.
        if (aNumeric && a.length !== b.length) return a.length - b.length;
        return a < b ? -1 : 1;
      }
      return left.length - right.length;
    };

    return (
      x.major - y.major ||
      x.minor - y.minor ||
      x.patch - y.patch ||
      (x.pre && y.pre
        ? comparePrelease(x.pre, y.pre)
        : x.pre
        ? -1
        : y.pre
        ? 1
        : 0)
    );
  }

  /**
   * Get whether the version change is non-breaking (SemVer-compatible).
   *
   * Downgrades are assumed to be backwards-**incompatible**, as new features
   * do not require a breaking version bump.
   *
   * @param from from version
   * @param to to version
   * @returns whether the version bump is non-breaking
   */
  static isNonBreakingVersionChange(from: string, to: string) {
    if (from === to) return true;

    // TODO: Handle `pre`?
    // TODO: Assume `0.0.x` is always breaking?
    const x = PgCommon.parseVersion(from);
    const y = PgCommon.parseVersion(to);
    if (x.major !== y.major) return false;
    if (x.minor === y.minor) return x.patch <= y.patch;
    if (x.major === 0 && y.major === 0) return false;
    return x.minor <= y.minor;
  }

  /**
   * Get send and receive event names
   *
   * @param eventName name of the custom event
   * @returns names of the send and receive
   */
  static getSendAndReceiveEventNames(eventName: string) {
    const send = eventName + "send";
    const receive = eventName + "receive";
    return { send, receive };
  }

  /**
   * Get static get and run event names
   *
   * @param eventName name of the custom event
   * @returns names of the get and run
   */
  static getStaticEventNames(eventName: string) {
    const get = eventName + "get";
    const run = eventName + "run";
    return { get, run };
  }

  /**
   * Get static get and set event names
   *
   * @param eventName name of the custom event
   * @returns names of the get and set
   */
  static getStaticStateEventNames(eventName: string) {
    const get = eventName + "get";
    const set = eventName + "set";
    return { get, set };
  }

  /**
   * Dispatch a custom DOM event
   *
   * @param name custom event name
   * @param detail data to send with the custom event
   */
  static createAndDispatchCustomEvent<T>(name: string, detail?: T) {
    const customEvent = new CustomEvent(name, { detail });
    document.dispatchEvent(customEvent);
  }

  /**
   * Dispatch a custom event and wait for receiver to resolve.
   *
   * @param eventName name of the custom event
   * @param data data to send
   * @returns the resolved data
   */
  static async sendAndReceiveCustomEvent<R, D = unknown>(
    eventName: string,
    data?: D
  ): Promise<R> {
    const eventNames = this.getSendAndReceiveEventNames(eventName);

    // Send data
    this.createAndDispatchCustomEvent(eventNames.send, data);

    // Wait for data
    return new Promise((res, rej) => {
      const handleReceive = (
        ev: UIEvent & { detail: { data: R; error?: string } }
      ) => {
        document.removeEventListener(
          eventNames.receive,
          handleReceive as EventListener
        );

        if (ev.detail.error) {
          rej({ message: ev.detail.error });
        } else {
          res(ev.detail.data);
        }
      };

      document.addEventListener(
        eventNames.receive,
        handleReceive as EventListener
      );
    });
  }

  /**
   * Handle change event.
   *
   * @param eventName name of the event
   * @param cb callback to run
   * @param initialRun if specified, the callback will run immediately with the
   * given `params.initialRun.value`. Any subsequent runs are only possible
   * through the custom event listener.
   * @returns a dispose function to clear the event
   */
  static onDidChange<T>(
    eventName: string,
    cb: (value: T) => any,
    // TODO: make it run by default
    initialRun?: { value: T }
  ): Disposable {
    type Event = UIEvent & { detail: T };

    const handle = (ev: Event) => cb(ev.detail);

    if (initialRun) handle({ detail: initialRun.value } as Event);

    document.addEventListener(eventName, handle as EventListener);
    return {
      dispose: () => {
        document.removeEventListener(eventName, handle as EventListener);
      },
    };
  }

  /**
   * Batch changes together.
   *
   * @param cb callback to run
   * @param onChanges onChange methods
   * @param ops options
   * - `delay`: debounce delay in ms
   * @returns a dispose function to clear all events
   */
  static batchChanges(
    cb: (value?: unknown) => void,
    onChanges: Array<(value: any) => Disposable>,
    opts?: { delay?: number }
  ): Disposable {
    // Intentionally initializing outside of the closure to share `sharedTimeout`
    const debounceOptions = { delay: opts?.delay ?? 0, sharedTimeout: {} };

    const disposables = onChanges.map((onChange) => {
      return onChange(PgCommon.debounce(cb, debounceOptions));
    });

    return {
      dispose: () => disposables.forEach((disposable) => disposable.dispose()),
    };
  }

  /**
   * Execute the given callback initially and on change.
   *
   * This is useful when an on change method doesn't fire an initial change event
   * but the use case requires to run the callback at start.
   *
   * @param onChange on change method
   * @param cb callback to run initially and on change
   * @param args callback arguments
   * @returns a dispose function to clear all events
   */
  static async executeInitial<A extends unknown[]>(
    onChange: (cb: (...args: A) => SyncOrAsync<void>) => Disposable,
    cb: (...args: A) => SyncOrAsync<void>,
    ...args: A
  ) {
    await cb(...args);
    return onChange(cb);
  }

  /**
   * Runs `setInterval` callback function only when the document has focus
   *
   * @param cb callback to run on interval
   * @param ms interval time amount in milliseconds
   * @returns a cleanup timer that should be called with `clearInterval`
   */
  static setIntervalOnFocus(cb: () => void, ms?: number) {
    return setInterval(() => {
      if (document.hasFocus()) cb();
    }, ms);
  }

  /**
   * Import file(s) from the user's file system
   *
   * @param onChange callback function to run when file input has changed
   * @param opts options
   * - `accept`: file extensions to accept
   * - `dir`: whether to accept directories
   */
  static async import<T>(
    onChange: (ev: Event & { target: HTMLInputElement }) => Promise<T>,
    opts?: { accept?: string; dir?: boolean }
  ): Promise<T> {
    return new Promise((res, rej) => {
      const el = document.createElement("input");
      el.type = "file";
      if (opts?.accept) el.accept = opts.accept;

      const dirProps = opts?.dir
        ? {
            webkitdirectory: "",
            mozdirectory: "",
            directory: "",
            multiple: true,
          }
        : {};
      for (const key in dirProps) {
        // @ts-ignore
        el[key] = dirProps[key];
      }

      el.onchange = async (ev) => {
        // @ts-ignore
        const result = await onChange(ev);
        res(result);
      };

      el.oncancel = () => {
        rej({ message: "User cancelled the request" });
      };

      el.click();
    });
  }

  /**
   * Export the given content as a file.
   *
   * @param name name of the exported file
   * @param content content of the exported file
   */
  static export(name: string, content: string | object) {
    const el = document.createElement("a");
    el.download = name;
    el.href = PgCommon.getDataUrl(content);
    el.click();
  }

  /**
   * Change the given input's value and dispatch `change` event correctly.
   *
   * @param inputEl input element
   * @param value input value to set
   */
  static changeInputValue(inputEl: HTMLInputElement, value: string) {
    // `input.value = value` does not trigger `Input` component's `onChange`
    Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value"
    )?.set?.call(inputEl, value);

    // `bubbles: true` is required in order to trigger `onChange`
    inputEl.dispatchEvent(new Event("change", { bubbles: true }));
  }

  /**
   * Make a noun plural
   *
   * @param noun name of the noun
   * @param length item length that will decide whether to make the noun plural
   * @param plural plural version of the name for irregular suffixes
   * @returns plural version of the noun
   */
  static makePlural(noun: string, length: number, plural?: string) {
    if (length > 1) return plural ?? noun + "s";
    return noun;
  }

  /**
   * Convert objects into pretty JSON strings.
   *
   * @param obj JSON object
   * @returns prettified string output
   */
  static toPrettyJson(obj: object) {
    return JSON.stringify(obj, null, 2);
  }

  /**
   * Append '/' to the end of the string.
   *
   * @param str string to append slash to
   * @returns the slash appended string
   */
  static appendSlash(str: string) {
    return str + (str.endsWith("/") ? "" : "/");
  }

  /**
   * Join the paths without caring about incorrect '/' inside paths.
   *
   * @param paths paths to join
   * @returns the joined path
   */
  static joinPaths(...paths: string[]) {
    return paths.reduce(
      (acc, p) => PgCommon.appendSlash(acc) + (p[0] === "/" ? p.slice(1) : p)
    );
  }

  /**
   * Compare paths to each other.
   *
   * @param pathOne first path
   * @param pathTwo second path
   * @returns whether the paths are equal
   */
  static isPathsEqual(pathOne: string, pathTwo: string) {
    return PgCommon.appendSlash(pathOne) === PgCommon.appendSlash(pathTwo);
  }

  /**
   * Get all of the matches of the `given` value from the `content`.
   *
   * @param content content to match all from
   * @param value value to match
   * @returns the match result
   */
  static matchAll(content: string, value: string | RegExp) {
    return [...content.matchAll(new RegExp(value, "g"))];
  }

  /**
   * Add space(s) before or after the string.
   *
   * @param str string input
   * @param amount the amount of space characters
   * @param opts -
   * - `type`: total or additional
   * - `position`: from the left or the right
   * @returns a new string with the space(s) added
   */
  static addSpace(
    str: string,
    amount: number,
    opts?: {
      type?: "total" | "additional";
      position?: "left" | "right";
    }
  ) {
    const space = " ".repeat(
      amount - (opts?.type === "additional" ? 0 : str.length)
    );
    return opts?.position === "right" ? str + space : space + str;
  }

  /**
   * Append "..." to the given `str` after `maxLength` bytes.
   *
   * @param str string to check the max length
   * @param maxLength maximum allowed byte length
   * @returns the original string or the part of the string until the `maxLength`
   */
  static withMaxLength(str: string, maxLength: number) {
    const FILLER = "...";
    if (str.length > maxLength) {
      return str.slice(0, maxLength - FILLER.length) + FILLER;
    }

    return str;
  }

  /**
   * Shorten the given string by only showing the first and last `chars` character.
   *
   * @param str string to shorten
   * @param amount amount of chars to show from beginning and end
   * @returns first and last (default: 3) chars of the given string and '...' in between
   */
  static shorten(str: string, amount: number = 3) {
    return str.slice(0, amount) + "..." + str.slice(-amount);
  }
}
