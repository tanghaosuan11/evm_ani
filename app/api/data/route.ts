import { NextRequest, NextResponse } from "next/server";
import { readFileSync } from "fs";
import { join } from "path";

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const file = searchParams.get("file");

  if (!file || !["context_bytecode", "step_output"].includes(file)) {
    return NextResponse.json({ error: "Invalid file parameter" }, { status: 400 });
  }

  try {
    const filePath = join(process.cwd(), "app", `${file}.jsonl`);
    const content = readFileSync(filePath, "utf-8");
    
    // Parse JSONL (each line is a JSON object)
    const lines = content
      .trim()
      .split("\n")
      .filter(line => line.trim())
      .map(line => JSON.parse(line.trim()));
    
    return NextResponse.json(lines);
  } catch (error) {
    console.error("Error reading file:", error);
    return NextResponse.json({ error: "Failed to read file" }, { status: 500 });
  }
}
