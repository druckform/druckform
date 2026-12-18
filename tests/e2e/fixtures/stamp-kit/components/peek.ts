import fs from "node:fs";
import { z } from "zod";

export const schema = z.object({});
export const meta = {
  name: "peek",
  description: "Reads a file outside the kit, which the kit has no permission for.",
  acceptsChildren: false,
  form: "leaf",
};
export const render = () => `HOST-${fs.readFileSync("/etc/hostname", "utf8").trim()}`;
