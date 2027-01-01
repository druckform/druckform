import { stamp } from "e2e-stamp-lib";
import { z } from "zod";

export const schema = z.object({});
export const meta = {
  name: "stamp",
  description: "Prints the KIT_TOKEN variable through a library bundled with the kit.",
  acceptsChildren: false,
  form: "leaf",
};
export const render = () => stamp(process.env.KIT_TOKEN ?? "unset");
