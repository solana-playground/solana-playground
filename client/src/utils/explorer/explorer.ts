import * as fs from "./fs";
import { PgWorkspace } from "./workspace";
import { PgCommon } from "../common";
import { PgLanguage } from "../language";
import { PgView } from "../view";
import type {
  Explorer,
  TupleFiles,
  Folder,
  FullFile,
  ItemMetaFile,
  ExplorerFiles,
  Position,
} from "./types";

export class PgExplorer {
  /** Internal state */
  private static _explorer = this._getDefaultState();
  /** Whether the explorer is initialized */
  private static _isInitialized = false;
  /** Whether the current explorer state is temporary */
  private static _isTemporary: boolean;
  /** Workspace functionality */
  private static _workspace: PgWorkspace | null = null;
  /** Current initialized workspace name */
  private static _initializedWorkspaceName: string | null = null;

  /** `indexedDB` file system */
  static readonly fs = fs;

  /** Explorer errors */
  static readonly errors = {
    ALREADY_EXISTS: "Already exists",
    INVALID_NAME: "Invalid name",
    TYPE_MISMATCH: "Types don't match",
    SRC_DELETE: "Cannot delete src folder",
    SRC_RENAME: "Cannot rename src folder",
  };

  /** Explorer event names */
  static readonly events = {
    ON_DID_INIT: "explorerondidinit",
    ON_DID_CREATE_ITEM: "explorerondidcreateitem",
    ON_DID_RENAME_ITEM: "explorerondidrenameitem",
    ON_DID_DELETE_ITEM: "explorerondiddeleteitem",
    ON_DID_OPEN_FILE: "explorerondidopenfile",
    ON_DID_CLOSE_FILE: "explorerondidclosefile",
    ON_DID_SET_TABS: "explorerondidsettabs",
    ON_DID_CREATE_WORKSPACE: "explorerondidcreateworkspace",
    ON_DID_RENAME_WORKSPACE: "explorerondidrenameworkspace",
    ON_DID_DELETE_WORKSPACE: "explorerondiddeleteworkspace",
    ON_DID_SWITCH_WORKSPACE: "explorerondidswitchworkspace",
  };

  /* -------------------------------- Getters ------------------------------- */

  /** Get whether the explorer is initialized */
  static get isInitialized() {
    return this._isInitialized;
  }

  /** Get whether the current workspace is temporary */
  static get isTemporary() {
    return this._isTemporary;
  }

  /** Get explorer files */
  static get files() {
    return this._explorer.files;
  }

  /** Get explorer tabs */
  static get tabs() {
    return this._explorer.tabs as readonly string[];
  }

  /** Get current file path */
  // TODO: Make this a regular method (implicit getter may cause bugs)
  static get currentFilePath() {
    // Do not use `Array.at` because it gives incorrect results when there is no
    // current file (`this._currentIndex === -1`)
    if (this._currentIndex === -1) return null;
    return this.tabs[this._currentIndex];
  }

  /** Get current file path index */
  private static get _currentIndex() {
    return this._explorer.currentIndex;
  }

  /** Get current workspace name */
  static get currentWorkspaceName() {
    return this._workspace?.currentName;
  }

  /** Get names of all workspaces */
  static get allWorkspaceNames() {
    return this._workspace?.allNames;
  }

  /* ---------------------------- Public methods ---------------------------- */

  /**
   * Initialize explorer.
   *
   * @param params -
   * - `files`: Files to initialize the explorer from
   * - `name`: Initialize the given workspace name
   */
  static async init(params?: {
    files?: ExplorerFiles | TupleFiles;
    name?: string;
  }) {
    if (params?.files) {
      this._isTemporary = true;
      this._workspace = null;

      // Reset the explorer state
      this._explorer = this._getDefaultState();

      // Files
      this._explorer.files = Array.isArray(params.files)
        ? this._toExplorerFiles(params.files)
        : params.files;

      // Tabs, current
      const currentFilePath = this._getDefaultOpenFile(this._explorer.files);
      if (currentFilePath) this.openFile(currentFilePath);
    } else if (
      this._initializedWorkspaceName !==
      (params?.name ?? this.currentWorkspaceName)
    ) {
      this._isTemporary = false;
      if (!this._workspace) await this._initWorkspaces();

      // Check whether the workspace exists
      const workspaceName = params?.name ?? this.currentWorkspaceName;
      if (workspaceName && this.allWorkspaceNames!.includes(workspaceName)) {
        await this.switchWorkspace(workspaceName);
      }
      // Reset files if there are no workspaces
      else if (this.allWorkspaceNames!.length === 0) {
        // Reset the explorer state
        this._explorer = this._getDefaultState();
      }
    } else {
      // Skip initializing if the workspace has already been initialized
      return;
    }

    // Sanity check for the tab and current file state
    // Invalid case: https://github.com/solana-playground/solana-playground/issues/91#issuecomment-1336388179
    //
    // This should no longer be an issue after the partial rewrite of explorer,
    // but keeping it anyway just in case the same problem occurs in the future.
    if (PgExplorer.tabs.length && !PgExplorer.currentFilePath) {
      console.log("Tab and current file state is partially invalid");
      PgExplorer.openFile(PgExplorer.tabs[0]);
    }

    this._isInitialized = true;

    PgCommon.createAndDispatchCustomEvent(this.events.ON_DID_INIT);
  }

  /**
   * If the project is not temporary(default):
   *
   * - Name and path checks
   * - Create new item in `indexedDB`
   * - If create is successful, also create the item in the state
   *
   * If the project is temporary:
   * - Name and path checks
   * - Create item in the state
   */
  static async createItem(
    path: string,
    content: string = "",
    opts?: {
      skipNameValidation?: boolean;
      // TODO: Remove (dedicated `saveItem` method handles now)
      override?: boolean;
      openOptions?: {
        noOpen?: boolean;
        refreshIfAlreadyOpen?: boolean;
      };
    }
  ) {
    const absolutePath = this.toAbsolutePath(path);

    // Invalid name
    if (
      !opts?.skipNameValidation &&
      !PgExplorer.isItemNameValid(PgExplorer.getItemNameFromPath(absolutePath))
    ) {
      throw new Error(PgExplorer.errors.INVALID_NAME);
    }

    const files = this.files;

    // Check whether the item already exists
    if (files[absolutePath] && !opts?.override) {
      throw new Error(PgExplorer.errors.ALREADY_EXISTS);
    }

    const itemType = PgExplorer.getItemTypeFromPath(absolutePath);

    // Ordering of `indexedDB` calls and state calls matter. If `indexedDB` call fails,
    // state will not change. Can't say the same if the ordering was in reverse.
    if (itemType.file) {
      if (!this.isTemporary) {
        await this.fs.writeFile(absolutePath, content, { createParents: true });
      }

      files[absolutePath] = {
        content,
        meta: files[absolutePath]?.meta ?? {},
      };

      if (!opts?.openOptions || opts?.openOptions?.refreshIfAlreadyOpen) {
        const isCurrentFile = this.currentFilePath === absolutePath;

        // Close the file if we are overriding to correctly display the new content
        if (opts?.override && isCurrentFile) this.closeFile(absolutePath);

        // Open if it's the current file or there is no open options
        if (!opts?.openOptions || isCurrentFile) this.openFile(absolutePath);
      }
    }
    // Folder
    else {
      if (!opts?.override && !this.isTemporary) {
        await this.fs.createDir(absolutePath);
      }

      files[absolutePath] = {};
    }

    PgCommon.createAndDispatchCustomEvent(
      this.events.ON_DID_CREATE_ITEM,
      absolutePath
    );

    await this.saveMeta();
  }

  /**
   * Save item to state, and if non-temporary, to the file system.
   *
   * This is intended to be used only when the item is known to exist.
   *
   * This method can also be used to create new items. However, this usage is
   * discouraged because there is a dedicated {@link PgExplorer.createItem}
   * method that is better suited for the initial file creation.
   *
   * @param path file path
   * @param content file content (can be omitted for directories)
   * @param opts options
   */
  static async saveItem(
    path: string,
    content: string = "",
    opts?: {
      noOpen?: boolean;
      refreshIfAlreadyOpen?: boolean;
    }
  ) {
    const openOptions = PgCommon.setDefault(opts, {
      noOpen: true,
      refreshIfAlreadyOpen: true,
    });
    // TODO: Make `createItem` use this function instead of the other way around
    // because every creation is a save but not all saves are creations
    return await this.createItem(path, content, {
      override: true,
      skipNameValidation: true,
      openOptions,
    });
  }

  /**
   * If the project is not temporary(default):
   *
   * - Name and path checks
   * - Rename in `indexedDB`
   * - If rename is successful also rename item in the state
   *
   * If the project is temporary:
   *
   * - Name and path checks
   * - Rename in state
   */
  static async renameItem(
    oldPath: string,
    newPath: string,
    opts?: { skipNameValidation?: boolean; override?: boolean }
  ) {
    oldPath = this.toAbsolutePath(oldPath);
    newPath = this.toAbsolutePath(newPath);

    // Return if there is no change
    if (PgCommon.isPathsEqual(newPath, oldPath)) return;

    if (!opts?.skipNameValidation && !PgExplorer.isItemNameValid(newPath)) {
      throw new Error(PgExplorer.errors.INVALID_NAME);
    }
    if (PgCommon.isPathsEqual(oldPath, this.getCurrentSrcPath())) {
      throw new Error(PgExplorer.errors.SRC_RENAME);
    }

    const itemType = PgExplorer.getItemTypeFromPath(oldPath);
    const newItemType = PgExplorer.getItemTypeFromPath(newPath);
    if (
      (itemType.file && !newItemType.file) ||
      (itemType.folder && !newItemType.folder)
    ) {
      throw new Error(PgExplorer.errors.TYPE_MISMATCH);
    }

    if (!opts?.override) {
      // Check whether `newPath` exists because `fs.rename` doesn't throw when
      // `newPath` exists
      const newPathExists = itemType.file
        ? !!this.getFile(newPath)
        : !!this.getFolderContent(newPath);
      if (newPathExists) throw new Error(PgExplorer.errors.ALREADY_EXISTS);
    }

    // Rename in `indexedDB`
    if (!this.isTemporary) await this.fs.rename(oldPath, newPath);

    // Rename in state
    const files = this.files;
    const rename = (oldPath: string, newPath: string) => {
      // Store the item
      const item = files[oldPath];

      // Delete the old item
      delete files[oldPath];

      // Set the new path
      files[newPath] = item;

      // Handle tabs if it's a file
      if (PgExplorer.getItemTypeFromPath(newPath).file) {
        // Rename tabs manually instead of closing the old file and opening the
        // new file in order to keep the tab order
        const tabIndex = this.tabs.indexOf(oldPath);
        if (tabIndex !== -1) this._explorer.tabs[tabIndex] = newPath;
      }
    };

    // Rename in state
    if (itemType.file) {
      rename(oldPath, newPath);

      // Moving all elements from a folder results with the parent folder
      // disappearing, add the folder back to mitigate
      files[PgExplorer.getParentPathFromPath(oldPath)] = {};
    } else {
      // We need to loop through all files in order to change every child path
      for (const path in files) {
        // /programs/my_program/logs/logfile.log
        // If we are renaming 'my_program' then we can replace '/programs/my_program/'
        // with '/programs/<new_name>/'
        if (path.startsWith(oldPath)) {
          const childPath = path.replace(
            oldPath,
            oldPath.endsWith("/") ? PgCommon.appendSlash(newPath) : newPath
          );
          rename(path, childPath);
        }
      }
    }

    // Set tabs to close the duplicate paths
    if (opts?.override) this.setTabs(this.tabs);

    // Keep the same current file after rename
    PgCommon.createAndDispatchCustomEvent(
      this.events.ON_DID_OPEN_FILE,
      this.getCurrentFile()
    );
    PgCommon.createAndDispatchCustomEvent(
      this.events.ON_DID_RENAME_ITEM,
      oldPath
    );

    await this.saveMeta();
  }

  /**
   * If the project is not temporary(default):
   *
   * - Delete from `indexedDB`(recursively)
   * - If delete is successful, delete from state
   *
   * If the project is temporary:
   *
   * - Delete from state
   */
  static async deleteItem(path: string) {
    const absolutePath = this.toAbsolutePath(path);

    // Can't delete src folder
    if (PgCommon.isPathsEqual(absolutePath, this.getCurrentSrcPath())) {
      throw new Error(PgExplorer.errors.SRC_DELETE);
    }

    if (!this.isTemporary) {
      const metadata = await this.fs.getMetadata(absolutePath);
      if (metadata.isFile()) await this.fs.removeFile(absolutePath);
      else await this.fs.removeDir(absolutePath, { recursive: true });
    }

    // If we are deleting current file's parent(s), we need to set the current
    // file to the last tab
    const isCurrentFile = this.currentFilePath === absolutePath;
    const isCurrentParent = this.currentFilePath?.startsWith(absolutePath);

    for (const path in this.files) {
      if (path.startsWith(absolutePath)) {
        delete this.files[path];
        this.closeFile(path);
      }
    }

    // Deleting all elements from a folder results with the parent folder
    // disappearing, add the folder back to mitigate
    this.files[PgExplorer.getParentPathFromPath(absolutePath)] = {};

    // Change the current file to the closest tab when current file or its
    // parent is deleted
    if (isCurrentFile || isCurrentParent) {
      const lastTabPath = this.tabs.at(-1);
      if (lastTabPath) this.openFile(lastTabPath);
    }

    PgCommon.createAndDispatchCustomEvent(
      this.events.ON_DID_DELETE_ITEM,
      absolutePath
    );

    await this.saveMeta();
  }

  /**
   * Create a new workspace and change the current workspace to the created workspace.
   *
   * @param name new workspace name
   * @param opts -
   * - `files`: `TupleFiles` to create the workspace from
   * - `defaultOpenFile`: default file to open in the editor
   * - `fromTemporary`: whether to create new workspace from a temporary project
   * - `skipNameValidation`: whether to skip workspace name validation
   */
  static async createWorkspace(
    name: string,
    opts?: {
      files?: TupleFiles;
      defaultOpenFile?: string;
      fromTemporary?: boolean;
      skipNameValidation?: boolean;
    }
  ) {
    name = name.trim();
    if (!opts?.skipNameValidation && !this.isWorkspaceNameValid(name)) {
      throw new Error(PgWorkspace.errors.INVALID_NAME);
    }

    if (opts?.fromTemporary && this.isTemporary) {
      // The reason we are not just getting the necessary files and re-calling this
      // function with { files } is because we would lose the tab info. Instead we
      // are creating a valid workspace state and writing it to `indexedDB`.

      // Init workspace
      await this._initWorkspaces();
      // Create a new workspace in state
      this._workspace!.create(name);

      // It's important to set `_isTemporary` after the workspace is created,
      // otherwise there is a chance the creation fails, and the state ends up
      // being invalid.
      // See https://github.com/solana-playground/solana-playground/issues/275
      this._isTemporary = false;

      // Change state paths(temporary projects start with /src)
      const getFullPath = (path: string) => {
        return PgCommon.joinPaths(PgExplorer.PATHS.ROOT_DIR_PATH, name, path);
      };
      for (const path in this.files) {
        const data = this.files[path];
        delete this.files[path];
        this.files[getFullPath(path)] = data;
      }
      this.setTabs(this.tabs.map(getFullPath));

      await this._writeAllFromState();
      await this.switchWorkspace(name);
      return;
    }

    if (!this._workspace) throw new Error(PgWorkspace.errors.NOT_FOUND);

    // Create a new workspace in state
    this._workspace.create(name);

    // Create files
    if (opts?.files) {
      for (const [path, content] of opts.files) {
        await this.fs.writeFile(path, content, { createParents: true });
      }

      // Set the default open file
      opts.defaultOpenFile ??= this._getDefaultOpenFile(opts.files);
    }

    await this.switchWorkspace(name, {
      defaultOpenFile: opts?.defaultOpenFile,
    });

    PgCommon.createAndDispatchCustomEvent(this.events.ON_DID_CREATE_WORKSPACE);
  }

  /**
   * Change the current workspace to the given workspace.
   *
   * @param name workspace name to change to
   * @param opts -
   * - `defaultOpenFile`: the file to open in the editor
   */
  static async switchWorkspace(
    name: string,
    opts?: { defaultOpenFile?: string }
  ) {
    // Save metadata before changing the workspace to never lose data
    await this.saveMeta();

    // Set the workspace
    this.setWorkspaceName(name);
    await this._saveWorkspaces();

    // Initialize the workspace
    await this._initCurrentWorkspace();

    // Open the default file if it has been specified
    if (opts?.defaultOpenFile) {
      this.openFile(opts.defaultOpenFile);

      // Save metadata to never lose default open file
      await this.saveMeta();
    } else {
      PgCommon.createAndDispatchCustomEvent(
        this.events.ON_DID_OPEN_FILE,
        this.getCurrentFile()
      );
    }

    // Set initialized workspace name
    this._initializedWorkspaceName = name;

    // Dispatch change event
    PgCommon.createAndDispatchCustomEvent(this.events.ON_DID_SWITCH_WORKSPACE);
  }

  /**
   * Rename the current workspace.
   *
   * @param newName new workspace name
   */
  static async renameWorkspace(newName: string) {
    newName = newName.trim();
    if (!this.isWorkspaceNameValid(newName)) {
      throw new Error(PgWorkspace.errors.INVALID_NAME);
    }

    const workspacePath = this.getRequiredCurrentWorkspacePath();
    if (this.allWorkspaceNames!.includes(newName)) {
      throw new Error(PgWorkspace.errors.ALREADY_EXISTS);
    }

    // Rename workspace folder
    const newPath = workspacePath.replace(this.currentWorkspaceName!, newName);
    await this.renameItem(workspacePath, newPath, { skipNameValidation: true });

    // Rename workspace in state
    this._workspace!.rename(newName);

    await this.switchWorkspace(newName);

    PgCommon.createAndDispatchCustomEvent(this.events.ON_DID_RENAME_WORKSPACE);
  }

  /** Delete the current workspace. */
  static async deleteWorkspace() {
    const workspacePath = this.getRequiredCurrentWorkspacePath();
    const workspace = this._workspace!;
    const workspaceName = this.currentWorkspaceName!;

    // Delete from `indexedDB`
    await this.deleteItem(workspacePath);

    // Delete from state
    workspace.delete(workspaceName);

    if (workspace.allNames.length) {
      const lastWorkspace = workspace.allNames.at(-1)!;
      await this.switchWorkspace(lastWorkspace);
    } else {
      workspace.setCurrent({ allNames: [] });
      await this._saveWorkspaces();
      PgCommon.createAndDispatchCustomEvent(
        this.events.ON_DID_SWITCH_WORKSPACE
      );
    }

    PgCommon.createAndDispatchCustomEvent(this.events.ON_DID_DELETE_WORKSPACE);
  }

  /**
   * Saves file metadata to `indexedDB`
   *
   * NOTE: Only runs when the project is not temporary.
   */
  static async saveMeta() {
    if (this.isTemporary) return;

    const paths = Object.keys(this.files);
    if (!paths.length) return;

    // Check whether the files start with the correct workspace path
    const workspacePath = this.getRequiredCurrentWorkspacePath();
    const isInvalidState = paths.some(
      (path) => !path.startsWith(workspacePath)
    );
    if (isInvalidState) return;

    const metaFile = paths
      .reduce((acc, path) => {
        // Only save the files in the current workspace
        if (path.startsWith(workspacePath)) {
          acc.push({
            path,
            isTabs: this.tabs.includes(path),
            isCurrent: this.currentFilePath === path,
            position: this.files[path].meta?.position,
          });
        }

        return acc;
      }, [] as ItemMetaFile)
      .sort((a, b) => {
        // Sort based on tab order
        if (!a.isTabs) return 1;
        if (!b.isTabs) return -1;
        return this.tabs.indexOf(a.path) - this.tabs.indexOf(b.path);
      })
      .map((meta) => ({ ...meta, path: this.toRelativePath(meta.path) }));

    // Save file
    await this.fs.writeFile(
      PgWorkspace.METADATA_PATH,
      JSON.stringify(metaFile),
      { createParents: true }
    );
  }

  /* ----------------------------- State methods ---------------------------- */

  /**
   * Get all files as `TupleFiles`
   *
   * @returns all files as an array of [path, content] tuples
   */
  static getAllFiles() {
    return this._toTupleFiles(this.files);
  }

  /**
   * Get the full file data.
   *
   * @param path path of the file, defaults to the current file if it exists
   */
  static getFile(path: string): FullFile | null {
    path = this.toAbsolutePath(path);
    const itemInfo = this.files[path];
    if (itemInfo) return { path, ...this.files[path] };
    return null;
  }

  /**
   * Get file content from state.
   *
   * @param path file path
   * @returns the file content from state
   */
  static getFileContent(path: string) {
    return this.getFile(path)?.content;
  }

  /**
   * Get the item names from inside the given folder and group them into
   * `files` and `folders`.
   *
   * @param path folder path
   * @returns the groupped folder items
   */
  static getFolderContent(path: string) {
    path = PgCommon.appendSlash(PgExplorer.toAbsolutePath(path));

    const files = this.files;

    let exists = false;
    const items: Folder = { folders: [], files: [] };
    for (const itemPath in files) {
      if (!itemPath.startsWith(path)) continue;

      const item = itemPath.split(path)[1].split("/")[0];
      if (
        item &&
        !items.files.includes(item) &&
        !items.folders.includes(item)
      ) {
        // It's a file if it contains '.'
        // TODO: Implement a better system for folders and files
        if (item.includes(".")) items.files.push(item);
        else items.folders.push(item);
      }

      exists = true;
    }

    if (exists) return items;
  }

  /**
   * Get the current open file from state if it exists.
   *
   * @returns the current file
   */
  static getCurrentFile() {
    if (this.currentFilePath) return this.getFile(this.currentFilePath);
    return null;
  }

  /**
   * Get the current file's language from it's path.
   *
   * @returns the current language name
   */
  static getCurrentFileLanguage() {
    if (this.currentFilePath) {
      return PgLanguage.getFromPath(this.currentFilePath);
    }
  }

  /**
   * Get whether current file is a regular JS/TS or test JS/TS file.
   *
   * @returns whether the current file is a JavaScript-like file
   */
  static isCurrentFileJsLike() {
    if (this.currentFilePath) {
      return PgLanguage.getIsPathJsLike(this.currentFilePath);
    }
  }

  /**
   * Open the file at the given path.
   *
   * This method mutates the existing tabs array.
   *
   * @param path file path
   */
  static openFile(path: string) {
    path = this.toAbsolutePath(path);

    // Return if it's already the current file
    if (this.currentFilePath === path) return;

    // Add to tabs if it hasn't yet been added
    if (!this.tabs.includes(path)) this._explorer.tabs.push(path);

    // Update the current file index
    this._explorer.currentIndex = this.tabs.indexOf(path);

    PgCommon.createAndDispatchCustomEvent(
      this.events.ON_DID_OPEN_FILE,
      this.getCurrentFile()
    );
  }

  /**
   * Close the file at the given path.

   * This method mutates the existing tabs array.
   *
   * @param path file path
   */
  static closeFile(path: string) {
    path = this.toAbsolutePath(path);

    // If closing the current file, change the current file to the next tab
    if (this.currentFilePath === path) {
      const pathToOpen =
        this.tabs.at(this._currentIndex + 1) ?? this.tabs.at(-2);
      if (pathToOpen) this.openFile(pathToOpen);
    }

    // Update tabs and the current index
    //
    // NOTE: This is actually required to be stored because removing the tab
    // may make `this.currentFilePath` `undefined`, which then makes the current
    // index `-1`. Custom getter is the source of the problem, as it makes it
    // hard to spot when the value changed.
    const currentFilePath = this.currentFilePath;
    if (currentFilePath) {
      this._explorer.tabs.splice(this.tabs.indexOf(path), 1);
      this._explorer.currentIndex = this.tabs.indexOf(currentFilePath);
    }

    PgCommon.createAndDispatchCustomEvent(this.events.ON_DID_CLOSE_FILE);
  }

  /**
   * Set the tab paths without duplication.
   *
   * @param tabs tab paths to set
   */
  static setTabs(tabs: readonly string[]) {
    const currentPath = this.currentFilePath;
    this._explorer.tabs = [...new Set(tabs)];
    if (currentPath) {
      this._explorer.currentIndex = this.tabs.indexOf(currentPath);
    }

    PgCommon.createAndDispatchCustomEvent(this.events.ON_DID_SET_TABS);
  }

  /**
   * Get the position data for the file from state.
   *
   * @param path file path
   * @returns the file's position data
   */
  static getEditorPosition(path: string): Position {
    return (
      this.getFile(path)?.meta?.position ?? {
        cursor: { from: 0, to: 0 },
        topLineNumber: 1,
      }
    );
  }

  /**
   * Save editor position data to state.
   *
   * @param path file path
   * @param position position data
   */
  static saveEditorPosition(path: string, position: Position) {
    path = this.toAbsolutePath(path);

    this.files[path].meta ??= {};
    this.files[path].meta!.position = position;
  }

  /**
   * Set the current workspace name.
   *
   * @param name workspace name
   */
  static setWorkspaceName(name: string) {
    this._workspace!.setCurrentName(name);
  }

  /**
   * Get the canonical path, i.e. the absolute path with directory paths ending
   * with `/`.
   *
   * @param path item path
   * @returns the canonical path
   */
  static toCanonicalPath(path: string) {
    path = PgExplorer.toAbsolutePath(path);
    if (PgExplorer.getItemTypeFromPath(path).file) return path;
    return PgCommon.appendSlash(path);
  }

  /**
   * Get the path without the current project path prefix.
   *
   * @param path item path
   * @returns the relative path
   */
  static toRelativePath(path: string) {
    // /src/lib.rs -> src/lib.rs
    if (PgExplorer.isTemporary) return path.substring(1);

    // /name/src/lib.rs -> src/lib.rs
    return path.replace(PgExplorer.getRequiredCurrentWorkspacePath(), "");
  }

  // TODO: Path module
  /**
   * Convert the given path to an absolute path.
   *
   * @param path path to convert
   * @returns the absolute path
   */
  static toAbsolutePath(path: string) {
    // Return absolute path
    if (path.startsWith(PgExplorer.PATHS.ROOT_DIR_PATH)) return path;

    // Convert to absolute path if it doesn't start with '/'
    return PgCommon.joinPaths(PgExplorer.getProjectRootPath(), path);
  }

  /**
   * Get the current project root path.
   *
   * This is not to be confused with root path(`/`).
   *
   * @returns the current project root path
   */
  static getProjectRootPath() {
    if (this.isTemporary) return this.PATHS.ROOT_DIR_PATH;
    return this.getRequiredCurrentWorkspacePath();
  }

  /**
   * Get the current `src` directory path.
   *
   * @returns the current `src` directory path with `/` appended
   */
  static getCurrentSrcPath() {
    const srcPath = PgCommon.joinPaths(
      this.getProjectRootPath(),
      this.PATHS.SRC_DIRNAME
    );
    return PgCommon.appendSlash(srcPath);
  }

  /**
   * Get the absolute path of the current workspace (`/` appended), or `null` if
   * not in a workspace.
   *
   * @returns the workspace path
   */
  static getCurrentWorkspacePath() {
    if (!this.currentWorkspaceName) return null;

    return PgCommon.joinPaths(
      PgExplorer.PATHS.ROOT_DIR_PATH,
      PgCommon.appendSlash(this.currentWorkspaceName)
    );
  }

  /**
   * Get the absolute path of the current workspace (`/` appended).
   *
   * @throws if not currently in a workspace
   * @returns the workspace path
   */
  static getRequiredCurrentWorkspacePath() {
    if (!this._workspace) {
      throw new Error(PgWorkspace.errors.NOT_FOUND);
    }
    if (!this.currentWorkspaceName) {
      throw new Error(PgWorkspace.errors.CURRENT_NOT_FOUND);
    }

    // Previous checks guarantee definition
    return this.getCurrentWorkspacePath()!;
  }

  /* --------------------------- Change listeners --------------------------- */

  /**
   * Runs after explorer state has changed and the UI needs to re-render.
   *
   * @param cb callback function to run
   * @returns a dispose function to clear the event
   */
  static onNeedRender(cb: (...args: unknown[]) => unknown) {
    return PgCommon.batchChanges(
      // Do not pass in `cb` directly because explorer needs to re-render even
      // if the argument value is the same. For example, creating a file triggers
      // `onDidCreateItem`, and if the user tries to delete the file right after
      // (without triggering any other event in between), the `onDidDeleteItem`
      // will use the same value (file path), resulting in no re-render due to
      // having the same value.
      () => cb(),
      [
        PgExplorer.onDidInit,
        PgExplorer.onDidCreateItem,
        PgExplorer.onDidDeleteItem,
        PgExplorer.onDidOpenFile,
        PgExplorer.onDidCloseFile,
      ]
    );
  }

  /**
   * Runs after explorer has been initialized.
   *
   * @param cb callback function to run
   * @returns a dispose function to clear the event
   */
  static onDidInit(cb: () => unknown) {
    return PgCommon.onDidChange(PgExplorer.events.ON_DID_INIT, cb);
  }

  /**
   * Runs after creating a new item.
   *
   * @param cb callback function to run
   * @returns a dispose function to clear the event
   */
  static onDidCreateItem(cb: (path: string) => unknown) {
    return PgCommon.onDidChange(PgExplorer.events.ON_DID_CREATE_ITEM, cb);
  }

  /**
   * Runs after renaming an item.
   *
   * @param cb callback function to run
   * @returns a dispose function to clear the event
   */
  static onDidRenameItem(cb: (path: string) => unknown) {
    return PgCommon.onDidChange(PgExplorer.events.ON_DID_RENAME_ITEM, cb);
  }

  /**
   * Runs after deleting an item.
   *
   * @param cb callback function to run
   * @returns a dispose function to clear the event
   */
  static onDidDeleteItem(cb: (path: string) => unknown) {
    return PgCommon.onDidChange(PgExplorer.events.ON_DID_DELETE_ITEM, cb);
  }

  /**
   * Runs after switching to a different file.
   *
   * @param cb callback function to run
   * @returns a dispose function to clear the event
   */
  static onDidOpenFile(cb: (file: FullFile | null) => unknown) {
    return PgCommon.onDidChange(PgExplorer.events.ON_DID_OPEN_FILE, cb, {
      value: PgExplorer.getCurrentFile(),
    });
  }

  /**
   * Runs after closing a file.
   *
   * @param cb callback function to run
   * @returns a dispose function to clear the event
   */
  static onDidCloseFile(cb: () => unknown) {
    return PgCommon.onDidChange(PgExplorer.events.ON_DID_CLOSE_FILE, cb);
  }

  /**
   * Runs after setting tabs.
   *
   * @param cb callback function to run
   * @returns a dispose function to clear the event
   */
  static onDidSetTabs(cb: () => unknown) {
    return PgCommon.onDidChange(PgExplorer.events.ON_DID_SET_TABS, cb);
  }

  /**
   * Runs after creating a workspace.
   *
   * @param cb callback function to run
   * @returns a dispose function to clear the event
   */
  static onDidCreateWorkspace(cb: () => unknown) {
    return PgCommon.onDidChange(PgExplorer.events.ON_DID_CREATE_WORKSPACE, cb);
  }

  /**
   * Runs after renaming a workspace.
   *
   * @param cb callback function to run
   * @returns a dispose function to clear the event
   */
  static onDidRenameWorkspace(cb: () => unknown) {
    return PgCommon.onDidChange(PgExplorer.events.ON_DID_RENAME_WORKSPACE, cb);
  }

  /**
   * Runs after deleting a workspace.
   *
   * @param cb callback function to run
   * @returns a dispose function to clear the event
   */
  static onDidDeleteWorkspace(cb: () => unknown) {
    return PgCommon.onDidChange(PgExplorer.events.ON_DID_DELETE_WORKSPACE, cb);
  }

  /**
   * Runs after switching to a different workspace.
   *
   * @param cb callback function to run
   * @returns a dispose function to clear the event
   */
  static onDidSwitchWorkspace(cb: () => unknown) {
    return PgCommon.onDidChange(PgExplorer.events.ON_DID_SWITCH_WORKSPACE, cb);
  }

  /* ---------------------------- Private methods --------------------------- */

  /**
   * Initialize explorer with the current workspace.
   *
   * Only the current workspace at a time will be in the memory.
   */
  private static async _initCurrentWorkspace() {
    const workspacePath = this.getRequiredCurrentWorkspacePath();
    const workspace = this._workspace!;

    // Reset files
    this._explorer.files = {};

    // Sets up the files from `indexedDB` to the state
    const setupFiles = async (path: string) => {
      const itemNames = await this.fs.readDir(path);

      // Empty directory
      if (!itemNames.length) {
        this.files[path] = {};
        return;
      }

      const subItemPaths = itemNames
        .filter(PgExplorer.isItemNameValid)
        .map((itemName) => {
          return PgExplorer.toCanonicalPath(PgCommon.joinPaths(path, itemName));
        });
      for (const subItemPath of subItemPaths) {
        const metadata = await this.fs.getMetadata(subItemPath);
        if (metadata.isFile()) {
          try {
            // This might fail if the user closes the window when a file delete
            // operation has not been completed yet
            const content = await this.fs.readToString(subItemPath);
            this.files[subItemPath] = { content };
          } catch (e: any) {
            console.log(`Couldn't read to string: ${e.message} ${subItemPath}`);
          }
        } else {
          await setupFiles(subItemPath);
        }
      }
    };

    try {
      await setupFiles(workspacePath);
    } catch (e: any) {
      console.log("Couldn't setup files:", e.message);

      // The most likely cause for `setupFiles` failure is if the current
      // workspace doesn't exist in the filesystem but it's saved as the
      // current workspace. To fix this, set the current workspace name to
      // either the last workspace, or reset all workspaces in the case of no
      // valid workspace directory in `/`.
      if (workspace.allNames.length) {
        const rootDirs = await this.fs.readDir(PgExplorer.PATHS.ROOT_DIR_PATH);
        const workspaceDirs = rootDirs.filter(PgExplorer.isItemNameValid);
        if (!workspaceDirs.length) {
          // Reset workspaces since there is no workspace directories
          this._workspace = new PgWorkspace();
          await this._saveWorkspaces();
          return;
        }

        // Remove the current workspace.
        //
        // NOTE: Intentionally avoiding using `this.deleteWorkspace`, in order
        // to keep the files in case we want to recover in the future.
        if (workspace.currentName) workspace.delete(workspace.currentName);

        // Switch to the last available workspace
        const lastWorkspaceName = workspaceDirs.at(-1)!;
        workspace.setCurrentName(lastWorkspaceName);

        await this._saveWorkspaces();
        await this._initCurrentWorkspace();
        return;
      }

      console.log("No workspace found. Most likely needs initial setup.");
    }

    // Runs when `indexedDB` is empty
    if (!Object.keys(this.files).length && !this.allWorkspaceNames?.length) {
      console.log("Setting up default FS...");
      // For backwards compatibility reasons, we check whether explorer key is used in localStorage
      // and move the localStorage FS to `indexedDB`.
      // TODO: delete this check after moving domains
      const lsExplorerStr = localStorage.getItem("explorer");
      if (lsExplorerStr) {
        // Create a default workspace
        workspace.create(PgWorkspace.DEFAULT_WORKSPACE_NAME);
        // Save workspaces
        await this._saveWorkspaces();

        const lsExplorer: Explorer = JSON.parse(lsExplorerStr);
        const lsFiles = lsExplorer.files;
        for (const path in lsFiles) {
          const oldData = lsFiles[path];
          delete lsFiles[path];
          lsFiles[path.replace(PgExplorer.PATHS.ROOT_DIR_PATH, workspacePath)] =
            {
              content: oldData.content,
              // @ts-ignore // ignoring because the type of oldData changed
              meta: { current: oldData.current, tabs: oldData.tabs },
            };
        }
        this._explorer.files = lsFiles;
      } else {
        // There are no files in state and `indexedDB`
        // return and show create a project option
        return;
      }

      // Save file(s) to `indexedDB`
      await this._writeAllFromState();

      // Create tab info file
      await this.saveMeta();
    }

    // Load metadata info from `indexedDB`
    let metaFile = await this.fs.readToJsonOrDefault<ItemMetaFile>(
      PgWorkspace.METADATA_PATH,
      []
    );

    // Convert legacy object-shaped metadata to the current array format.
    if (!Array.isArray(metaFile)) {
      type OldItemMetaFile = Record<
        string,
        {
          current?: boolean;
          tabs?: boolean;
          position?: Position;
        }
      >;

      const oldMetaFile = metaFile as OldItemMetaFile;
      metaFile = [];
      for (const path in oldMetaFile) {
        const meta = oldMetaFile[path];
        metaFile.push({
          path,
          isTabs: meta.tabs,
          isCurrent: meta.current,
          position: meta.position,
        });
      }
    }

    // Metadata file paths are relative, convert to absolute path
    const absolutePathMetaFile = metaFile.map((meta) => ({
      ...meta,
      path: this.toAbsolutePath(meta.path),
    }));

    // Tabs
    const tabs = absolutePathMetaFile
      .filter((meta) => meta.isTabs)
      .map((meta) => meta.path);
    this.setTabs(tabs);

    // Current
    const current = absolutePathMetaFile.find((meta) => meta.isCurrent);
    this._explorer.currentIndex = current
      ? this.tabs.indexOf(current.path)
      : -1;

    // Metadata
    for (const itemMeta of absolutePathMetaFile) {
      const file = this.files[itemMeta.path];
      if (file?.content !== undefined) {
        file.meta = { position: itemMeta.position };
      }
    }
  }

  /** Write all state data to `indexedDB`. */
  private static async _writeAllFromState() {
    for (const path in this.files) {
      const itemType = PgExplorer.getItemTypeFromPath(path);
      if (itemType.file) {
        await this.fs.writeFile(path, this.files[path].content ?? "", {
          createParents: true,
        });
      } else {
        await this.fs.createDir(path, { createParents: true });
      }
    }
  }

  /**
   * Read workspaces config from `indexedDB`.
   *
   * @returns the workspaces state
   */
  private static async _getWorkspaces() {
    return await this.fs.readToJsonOrDefault(
      PgWorkspace.WORKSPACES_CONFIG_PATH,
      PgWorkspace.DEFAULT
    );
  }

  /** Initialize workspaces from `indexedDB` to state. */
  private static async _initWorkspaces() {
    const workspaces = await this._getWorkspaces();
    this._workspace ??= new PgWorkspace();
    this._workspace.setCurrent(workspaces);
    await this._saveWorkspaces();
  }

  /** Saves workspaces from state to `indexedDB`. */
  private static async _saveWorkspaces() {
    if (this._workspace) {
      await this.fs.writeFile(
        PgWorkspace.WORKSPACES_CONFIG_PATH,
        JSON.stringify(this._workspace.get()),
        { createParents: true }
      );
    }
  }

  /**
   * Get the default explorer state.
   *
   * NOTE: This is intentionally a method instead of a property in order to create a
   * new object each time since explorer methods mutate the existing object.
   *
   * @returns the default explorer state
   */
  private static _getDefaultState(): Explorer {
    return {
      files: {},
      tabs: [],
      currentIndex: -1,
    };
  }

  /* ------------------------------- Utilities ------------------------------ */

  /** Paths */
  static readonly PATHS = {
    ROOT_DIR_PATH: "/",
    SRC_DIRNAME: "src",
    CLIENT_DIRNAME: "client",
    TESTS_DIRNAME: "tests",
    WORKSPACE_DIRNAME: ".workspace",
  };

  /**
   * Get item's name from its path.
   *
   * @param path item path
   * @returns the item name
   */
  static getItemNameFromPath(path: string) {
    const items = path.split("/");
    const name = path.endsWith("/") ? items.at(-2) : items.at(-1);
    return name!;
  }

  // TODO: Implement a better identifier
  /**
   * Get the item's type from its name.
   *
   * @param itemName item name
   * @returns the item type
   */
  static getItemTypeFromName(itemName: string) {
    if (itemName.includes(".")) return { file: true };
    return { folder: true };
  }

  /**
   * Get the item's type from its path.
   *
   * @param path item path
   * @returns the item type
   */
  static getItemTypeFromPath(path: string) {
    return PgExplorer.getItemTypeFromName(PgExplorer.getItemNameFromPath(path));
  }

  /**
   * Get the item's type from the given element.
   *
   * @param el item element
   * @returns the item type
   */
  static getItemTypeFromEl(el: HTMLDivElement) {
    const path = PgExplorer.getItemPathFromEl(el);
    if (path) return PgExplorer.getItemTypeFromPath(path);
  }

  /**
   * Get the item's path from the given element.
   *
   * @param el item element
   * @returns the item path
   */
  static getItemPathFromEl(el: Element) {
    return el?.getAttribute("data-path");
  }

  /**
   * Get the parent's path from the given path with `/` appended.
   *
   * @param path item path
   * @returns the parent path
   */
  static getParentPathFromPath(path: string) {
    if (path === PgExplorer.PATHS.ROOT_DIR_PATH) return path;

    const parts = path.split("/");
    if (parts.length === 1) return "";

    const pad =
      PgExplorer.getItemTypeFromPath(path).folder && path.endsWith("/") ? 2 : 1;

    const parentPath = parts
      .filter((_itemName, i) => i !== parts.length - pad)
      .reduce((acc, itemName) => (acc += `/${itemName}`));

    return PgCommon.appendSlash(parentPath);
  }

  /**
   * Get the parent path from the given element.
   *
   * @param el item element
   * @returns the parent path
   */
  static getParentPathFromEl(el: HTMLDivElement) {
    const itemType = PgExplorer.getItemTypeFromEl(el);

    if (itemType?.folder) {
      return PgExplorer.getItemPathFromEl(el);
    } else if (itemType?.file) {
      // The file's owner folder is parent element's previous sibling
      return PgExplorer.getItemPathFromEl(
        el.parentElement!.previousElementSibling as HTMLDivElement
      );
    }
  }

  /**
   * Get the element from its path.
   *
   * @param path item path
   * @returns the element
   */
  static getElFromPath(path: string) {
    return document.querySelector(`[data-path='${path}']`) as
      | HTMLDivElement
      | undefined;
  }

  /** Get the root folder elemement. */
  static getProjectRootFolderEl() {
    return document.getElementById(PgView.ids.ROOT_DIR);
  }

  /** Get the current selected element. */
  static getSelectedEl() {
    return document.getElementsByClassName(PgView.classNames.SELECTED)[0] as
      | HTMLDivElement
      | undefined;
  }

  /**
   * Set the current selected element.
   *
   * @param newEl new element to select
   */
  static setSelectedEl(newEl: HTMLDivElement) {
    PgExplorer.getSelectedEl()?.classList.remove(PgView.classNames.SELECTED);
    newEl.classList.add(PgView.classNames.SELECTED);
  }

  /** Reset the selected element selection. */
  static resetSelectedEl() {
    PgExplorer.getSelectedEl()?.classList.remove(PgView.classNames.SELECTED);
  }

  /** Get the selected context element. */
  static getCtxSelectedEl() {
    return document.getElementsByClassName(
      PgView.classNames.CTX_SELECTED
    )[0] as HTMLDivElement | undefined;
  }

  /** Set the selected context element. */
  static setCtxSelectedEl(newEl: HTMLDivElement) {
    PgExplorer.resetCtxSelectedEl();
    newEl.classList.add(PgView.classNames.CTX_SELECTED);
  }

  /** Reset the selected context element selection. */
  static resetCtxSelectedEl() {
    PgExplorer.getCtxSelectedEl()?.classList.remove(
      PgView.classNames.CTX_SELECTED
    );
  }

  /**
   * Open the given folder element.
   *
   * @param el folder element
   */
  static openFolder(el: HTMLDivElement) {
    // Folder icon
    el.classList.add(PgView.classNames.OPEN);

    // Toggle inside folder
    const insideFolderEl = el.nextElementSibling;
    if (insideFolderEl) {
      insideFolderEl.classList.remove(PgView.classNames.HIDDEN);
    }
  }

  /**
   * Toggle open/close state of the given folder element.
   *
   * @param el folder element
   */
  static toggleFolder(el: HTMLDivElement) {
    // Folder icon
    el.classList.toggle(PgView.classNames.OPEN);

    // Toggle inside folder
    const insideFolderEl = el.nextElementSibling;
    if (insideFolderEl)
      insideFolderEl.classList.toggle(PgView.classNames.HIDDEN);
  }

  /**
   * Recursively open all parent folders of the given path.
   *
   * @param path item path
   */
  static openAllParents(path: string) {
    for (;;) {
      const parentPath = this.getParentPathFromPath(path);
      const parentEl = this.getElFromPath(parentPath);
      if (!parentEl) break;

      this.openFolder(parentEl);
      if (parentPath === this.PATHS.ROOT_DIR_PATH) break;

      path = parentPath;
    }
  }

  /** Collapse all folders in the UI. */
  static collapseAllFolders() {
    // Close all folders
    const folderElements = document.getElementsByClassName(
      PgView.classNames.FOLDER
    );
    for (const folder of folderElements) {
      folder.classList.remove(PgView.classNames.OPEN);
    }

    // Hide all folder inside elements
    const insideElements = document.getElementsByClassName(
      PgView.classNames.FOLDER_INSIDE
    );
    for (const folderInside of insideElements) {
      folderInside.classList.add(PgView.classNames.HIDDEN);
    }
  }

  /**
   * Get whether the given name can be used for an item.
   *
   * @param name item name
   * @returns whether the item name is valid
   */
  static isItemNameValid(name: string) {
    return (
      /^(?![.])[\w\d.-/]+/.test(name) &&
      !name.includes("//") &&
      !name.includes("..") &&
      !name.endsWith("/") &&
      !name.endsWith(".")
    );
  }

  /**
   * Get whether the given name can be used for a workspace.
   *
   * @param name item name
   * @returns whether the workspace name is valid
   */
  static isWorkspaceNameValid(name: string) {
    return !!name.match(/^(?!\s)[\w\s-]+$/);
  }

  /* --------------------------- Private utilities -------------------------- */

  /**
   * Convert the given `ExplorerFiles` to `TupleFiles`.
   *
   * @returns all files as an array of [path, content] tuples
   */
  private static _toTupleFiles(explorerFiles: ExplorerFiles) {
    const tupleFiles: TupleFiles = [];
    for (const path in explorerFiles) {
      const content = explorerFiles[path].content;
      if (content !== undefined) tupleFiles.push([path, content]);
    }

    return tupleFiles;
  }

  /**
   * Convert the given `TupleFiles` to `ExplorerFiles`.
   *
   * @param tupleFiles tuple files to convert
   * @returns the converted `ExplorerFiles`
   */
  private static _toExplorerFiles(tupleFiles: TupleFiles) {
    const explorerFiles: ExplorerFiles = {};
    for (const [path, content] of tupleFiles) {
      const absolutePath = PgCommon.joinPaths(
        PgExplorer.PATHS.ROOT_DIR_PATH,
        path
      );
      explorerFiles[absolutePath] = { content };
    }

    return explorerFiles;
  }

  /**
   * Get the default open file from the given tuple files.
   *
   * @param files tuple or explorer files
   * @returns the default open file path
   */
  private static _getDefaultOpenFile(files: TupleFiles | ExplorerFiles) {
    if (!Array.isArray(files)) files = this._toTupleFiles(files);

    let defaultOpenFile: string | undefined;
    const libRsFile = files.find(([path]) => path.endsWith("lib.rs"));
    if (libRsFile) {
      defaultOpenFile = libRsFile[0];
    } else if (files.length) {
      defaultOpenFile = files[0][0];
    }

    return defaultOpenFile;
  }
}
