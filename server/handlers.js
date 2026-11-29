
import OpenAI from "openai";

const MODEL =
  process.env.NVIDIA_MODEL ||
  "nvidia/nemotron-3.5-super-vl-120b-a12b";

const client = new OpenAI({
  apiKey: process.env.NVIDIA_API_KEY,
  baseURL: "https://integrate.api.nvidia.com/v1",
});

export function createChatHandler() {
  return async function handler(req, res) {
    if (req.method !== "POST") {
      return res.status(405).json({
        error: "Method not allowed",
      });
    }

    if (!process.env.NVIDIA_API_KEY) {
      return res.status(500).json({
        error: "NVIDIA API key is not configured",
      });
    }

    try {
      const { messages } = req.body || {};

      if (!Array.isArray(messages) || messages.length === 0) {
        return res.status(400).json({
          error: "Messages are required",
        });
      }

      const validMessages = messages.every(
        (message) =>
          message &&
          ["system", "user", "assistant"].includes(message.role) &&
          typeof message.content === "string"
      );

      if (!validMessages) {
        return res.status(400).json({
          error: "Invalid message format",
        });
      }

      const response = await client.chat.completions.create({
        model: MODEL,
        messages,
        temperature: 0.7,
        max_tokens: 2048,
      });

      const reply =
        response.choices?.[0]?.message?.content;

      if (!reply) {
        return res.status(502).json({
          error: "The AI returned an empty response",
        });
      }

      return res.status(200).json({
        reply,
      });
    } catch (error) {
      console.error("NVIDIA API error:", error.message);

      return res.status(500).json({
        error: "Failed to generate AI response",
      });
    }
  };
}
