export interface VersionCheck {
  level: "ok" | "warning" | "error";
  message?: string;
}

function majorMinor(v: string): [number, number] {
  const [major = "0", minor = "0"] = v.split(".");
  return [Number.parseInt(major, 10), Number.parseInt(minor, 10)];
}

/** Whether a kit that lists `versions` (`<major>.<minor>`) supports this druckform. */
export function checkVersions(
  kit: string,
  versions: string[] | undefined,
  druckform: string,
): VersionCheck {
  if (versions === undefined) {
    return {
      level: "error",
      message: `Kit '${kit}' does not say which druckform versions it supports. Add "druckform": { "versions": ["<major.minor>"] } to its package.json.`,
    };
  }
  const [major, minor] = majorMinor(druckform);
  const current = `${major}.${minor}`;
  if (versions.includes(current)) return { level: "ok" };
  const list = versions.join(", ");
  const sameMajor = versions.some((v) => majorMinor(v)[0] === major);
  if (major >= 1 && sameMajor) {
    return {
      level: "warning",
      message: `Kit '${kit}' lists druckform ${list} but not ${current}; it may still work.`,
    };
  }
  return {
    level: "error",
    message: `Kit '${kit}' supports druckform ${list}, not ${current}. Use a kit version made for druckform ${current}.`,
  };
}
