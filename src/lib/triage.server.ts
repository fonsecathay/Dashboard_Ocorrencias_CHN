import { GatewayError, streamResponse } from "@lovable.dev/ai-gateway";
import { z } from "zod";
import { CATEGORIAS } from "./dashboard-data";
import { isTriageCategory, type TriageClassification } from "./triage";

const responseSchema = z.object({
  items: z.array(z.object({
    id: z.string(),
    summary: z.string(),
    categoria: z.string(),
    severity: z.enum(["Baixa", "Média", "Alta"]),
    confidence: z.number().min(0).max(1),
  })),
});

const jsonSchema = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          summary: { type: "string" },
          categoria: { type: "string", enum: CATEGORIAS },
          severity: { type: "string", enum: ["Baixa", "Média", "Alta"] },
          confidence: { type: "number" },
        },
        required: ["id", "summary", "categoria", "severity", "confidence"],
        additionalProperties: false,
      },
    },
  },
  required: ["items"],
  additionalProperties: false,
};

export async function classifyTriageBatch(messages: { id: string; text: string }[]): Promise<TriageClassification[]> {
  if (messages.length === 0) return [];

  try {
    const prompt = `Você classifica ocorrências hospitalares recebidas por WhatsApp para revisão humana.
Para cada mensagem, produza um resumo objetivo em português, sem inventar fatos e preservando datas, locais e reclamações importantes.
Escolha exatamente uma categoria desta lista: ${CATEGORIAS.join(", ")}.
Severidade: Alta quando houver risco à segurança do paciente, restrição alimentar ou dano relevante; Média para falhas operacionais com impacto no atendimento; Baixa para desconfortos ou dúvidas sem risco imediato.
Confiança: número de 0 a 1 que representa sua certeza na classificação, sem usar 1 por padrão.
Retorne somente o JSON solicitado, com um item para cada id recebido.

Mensagens:
${JSON.stringify(messages)}`;

    const stream = await streamResponse({
      model: "openai/gpt-6-astra",
      input: [{ role: "user", content: prompt }],
      reasoning: { effort: "low" },
      text: {
        format: {
          type: "json_schema",
          name: "triage_classification",
          strict: true,
          schema: jsonSchema,
        },
      },
    });

    let output = "";
    let completed = false;
    for await (const event of stream) {
      if (event.type === "response.output_text.delta") output += event.delta;
      if (event.type === "response.output_text.done") output = event.text;
      if (event.type === "response.failed") throw new Error("A classificação automática falhou.");
      if (event.type === "response.incomplete") {
        if (event.response.incomplete_details?.reason === "content_filter") {
          throw new Error("A classificação foi interrompida pelo filtro de conteúdo.");
        }
        throw new Error("A classificação automática ficou incompleta.");
      }
      if (event.type === "response.completed") {
        if (event.response.status !== "completed") throw new Error("A classificação automática não foi concluída.");
        completed = true;
        if (!output) {
          for (const item of event.response.output) {
            if (item.type !== "message") continue;
            for (const content of item.content) {
              if (content.type === "output_text") output += content.text;
              if (content.type === "refusal") throw new Error("O classificador recusou esta mensagem.");
            }
          }
        }
      }
    }

    if (!completed || !output.trim()) throw new Error("A classificação automática não retornou um resultado completo.");
    const jsonText = output.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    const parsed = responseSchema.parse(JSON.parse(jsonText));
    return parsed.items.flatMap((item) => isTriageCategory(item.categoria)
      ? [{ ...item, categoria: item.categoria }]
      : []);
  } catch (error) {
    if (error instanceof GatewayError) {
      console.error("Triage classification gateway error", error.toJSON());
      throw new Error("Não foi possível concluir a classificação automática.");
    }
    console.error("Triage classification error", error instanceof Error ? error.message : error);
    throw error;
  }
}
