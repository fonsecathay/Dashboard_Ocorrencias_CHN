import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { classifyTriageBatch } from "./triage.server";

const inputSchema = z.object({
  messages: z.array(z.object({
    id: z.string(),
    text: z.string().min(1).max(4000),
  })).max(50),
});

export const classifyTriage = createServerFn({ method: "POST" })
  .inputValidator((data) => inputSchema.parse(data))
  .handler(async ({ data }) => {
    try {
      return { items: await classifyTriageBatch(data.messages) };
    } catch {
      return { items: [], error: "A classificação automática não está disponível agora." };
    }
  });
