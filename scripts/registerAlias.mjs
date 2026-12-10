// Used with node --import ./scripts/registerAlias.mjs ...
import { register } from "node:module";

register("./aliasHooks.mjs", import.meta.url);
