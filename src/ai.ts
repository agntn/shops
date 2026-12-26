import { toAiTools, type AiTools } from "@agntn/tools/ai";
import { shopTools } from "./tools.ts";

/** AI SDK tools keyed by the same names as MCP, Pi and OMP. */
export const shopsAiTools: AiTools<typeof shopTools> = toAiTools(shopTools);
