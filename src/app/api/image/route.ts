import { NextRequest, NextResponse } from "next/server";
import { HfInference } from "@huggingface/inference";

export const maxDuration = 60; // seconds — requires Vercel Pro for >10s

export async function POST(req: NextRequest) {
  const { prompt } = await req.json();

  if (!prompt) {
    return NextResponse.json({ error: "Prompt is required" }, { status: 400 });
  }

  const hfToken = process.env.HF_TOKEN;
  if (!hfToken) {
    return NextResponse.json(
      { error: "HF_TOKEN is not set in .env.local" },
      { status: 500 }
    );
  }

  const hf = new HfInference(hfToken);

  try {
    const result = await hf.textToImage({
      model: "stabilityai/stable-diffusion-xl-base-1.0",
      inputs: prompt,
      parameters: { num_inference_steps: 25 },
    });

    const blob = result as unknown as Blob;
    const arrayBuffer = await blob.arrayBuffer();
    const base64 = Buffer.from(arrayBuffer).toString("base64");
    const mimeType = blob.type || "image/png";

    return NextResponse.json({ image: `data:${mimeType};base64,${base64}` });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
