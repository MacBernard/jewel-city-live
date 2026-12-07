import { describe, it, expect } from "vitest";
import {
  browserPreviewCheckDrive,
  DEFAULT_LIBRARY_PATH,
  defaultBackupFileForLibrary,
  formatBytes,
  validateLibraryMoveDestination,
} from "../librarySettings";

describe("Data Library Location Settings & Safety Guards", () => {
  it("defaults to C:\\Users\\bened\\Documents\\Jewel City Live with backups inside backups\\", () => {
    expect(DEFAULT_LIBRARY_PATH).toBe("C:\\Users\\bened\\Documents\\Jewel City Live");
    const backup = defaultBackupFileForLibrary(DEFAULT_LIBRARY_PATH);
    expect(backup).toMatch(
      /^C:\\Users\\bened\\Documents\\Jewel City Live\\backups\\jewel_city_live_backup_\d{4}-\d{2}-\d{2}\.db$/
    );
  });

  it("blocks invalid, identical, or nested move-library destinations", () => {
    const cur = "C:\\Users\\bened\\Documents\\Jewel City Live";
    expect(validateLibraryMoveDestination(cur, "")).toMatch(/Enter a destination/i);
    expect(validateLibraryMoveDestination(cur, "relative\\folder")).toMatch(/absolute path/i);
    expect(
      validateLibraryMoveDestination(cur, "c:/users/bened/documents/jewel city live/")
    ).toMatch(/already your active/i);
    expect(
      validateLibraryMoveDestination(cur, "C:\\Users\\bened\\Documents\\Jewel City Live\\Sub")
    ).toMatch(/inside or an ancestor/i);
    expect(validateLibraryMoveDestination(cur, "C:\\Users\\bened\\Documents")).toMatch(
      /inside or an ancestor/i
    );
  });

  it("accepts valid separate folders and sibling folders with shared prefixes", () => {
    const cur = "C:\\Users\\bened\\Documents\\Jewel City Live";
    expect(validateLibraryMoveDestination(cur, "D:\\Church\\Jewel City Live")).toBeNull();
    expect(
      validateLibraryMoveDestination(cur, "C:\\Users\\bened\\Documents\\Jewel City Live 2")
    ).toBeNull();
  });

  it("warns on removable drives and UNC network shares", () => {
    const internal = browserPreviewCheckDrive("C:\\Users\\bened\\Documents\\Jewel City Live");
    expect(internal.isRemovable).toBe(false);
    expect(internal.warning).toBeNull();

    const removable = browserPreviewCheckDrive("E:\\Jewel City Live");
    expect(removable.isRemovable).toBe(true);
    expect(removable.warning).toMatch(/removable drive/i);

    const unc = browserPreviewCheckDrive("\\\\ChurchNAS\\Projection\\Jewel City Live");
    expect(unc.isNetwork).toBe(true);
    expect(unc.warning).toMatch(/network share/i);
  });

  it("formats storage sizes cleanly", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
  });
});
