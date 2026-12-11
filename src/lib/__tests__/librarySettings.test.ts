import { describe, it, expect } from "vitest";
import {
  browserPreviewCheckDrive,
  DEFAULT_LIBRARY_PATH,
  defaultBackupFileForLibrary,
  formatBytes,
  validateLibraryMoveDestination,
} from "../librarySettings";

describe("Data Library Location Settings & Safety Guards", () => {
  it("defaults to C:\\Users\\bened\\Documents\\Jewel City Presenter with backups inside backups\\", () => {
    expect(DEFAULT_LIBRARY_PATH).toBe("C:\\Users\\bened\\Documents\\Jewel City Presenter");
    const backup = defaultBackupFileForLibrary(DEFAULT_LIBRARY_PATH);
    expect(backup).toMatch(
      /^C:\\Users\\bened\\Documents\\Jewel City Presenter\\backups\\jewel_city_presenter_backup_\d{4}-\d{2}-\d{2}\.db$/
    );
  });

  it("blocks invalid, identical, or nested move-library destinations", () => {
    const cur = "C:\\Users\\bened\\Documents\\Jewel City Presenter";
    expect(validateLibraryMoveDestination(cur, "")).toMatch(/Enter a destination/i);
    expect(validateLibraryMoveDestination(cur, "relative\\folder")).toMatch(/absolute path/i);
    expect(
      validateLibraryMoveDestination(cur, "c:/users/bened/documents/jewel city presenter/")
    ).toMatch(/already your active/i);
    expect(
      validateLibraryMoveDestination(cur, "C:\\Users\\bened\\Documents\\Jewel City Presenter\\Sub")
    ).toMatch(/inside or an ancestor/i);
    expect(validateLibraryMoveDestination(cur, "C:\\Users\\bened\\Documents")).toMatch(
      /inside or an ancestor/i
    );
  });

  it("accepts valid separate folders and sibling folders with shared prefixes", () => {
    const cur = "C:\\Users\\bened\\Documents\\Jewel City Presenter";
    expect(validateLibraryMoveDestination(cur, "D:\\Church\\Jewel City Presenter")).toBeNull();
    expect(
      validateLibraryMoveDestination(cur, "C:\\Users\\bened\\Documents\\Jewel City Presenter 2")
    ).toBeNull();
  });

  it("warns on removable drives and UNC network shares", () => {
    const internal = browserPreviewCheckDrive("C:\\Users\\bened\\Documents\\Jewel City Presenter");
    expect(internal.isRemovable).toBe(false);
    expect(internal.warning).toBeNull();

    const removable = browserPreviewCheckDrive("E:\\Jewel City Presenter");
    expect(removable.isRemovable).toBe(true);
    expect(removable.warning).toMatch(/removable drive/i);

    const unc = browserPreviewCheckDrive("\\\\ChurchNAS\\Projection\\Jewel City Presenter");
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
