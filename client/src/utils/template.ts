import { PgCommon } from "./common";
import type { TupleFiles } from "./explorer";

export class PgTemplate {
  /**
   * Get all files of the template.
   *
   * NOTE: The files do not have to be in playground layout format.
   *
   * @param name template name
   * @returns template files
   */
  static async getFiles(name: string): Promise<TupleFiles> {
    const templatePath = `/templates/${name}`;
    const paths = await PgCommon.fetchJson<string[]>(
      PgCommon.joinPaths(templatePath, "paths.json")
    );
    const contents = await Promise.all(
      paths
        .map((path) => PgCommon.joinPaths(templatePath, path))
        .map(PgCommon.fetchText)
    );
    return paths.map((path, i) => [path, contents[i]]);
  }

  /**
   * Get template data (metadata) from files.
   *
   * @param files template files
   * @returns the template metadata
   */
  static getMetadataFromFiles(files: TupleFiles) {
    const PACKAGE_NAME_VERSION_REGEX =
      /\[package\]name\s*=\s*"(.*?)"version\s*=\s*"(.*?)"/;
    const manifestResults = files
      .map(([path, content]) => {
        if (!path.endsWith("Cargo.toml")) return null;
        return PACKAGE_NAME_VERSION_REGEX.exec(content.replaceAll("\n", ""));
      })
      .filter(PgCommon.isNonNullish);
    switch (manifestResults.length) {
      case 0:
        throw new Error("Failed to find template manifest");
      case 1: {
        const [, name, version] = manifestResults[0];
        return { name, version };
      }
      default:
        throw new Error(
          `Unexpected amount of manifests (${manifestResults.length})`
        );
    }
  }
}
