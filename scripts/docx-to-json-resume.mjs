#!/usr/bin/env node
/**
 * Converts a .docx resume to JSON Resume format using mammoth (text extraction)
 * and the xAI API (structuring).
 *
 * Usage:
 *   node --env-file=.env scripts/docx-to-json-resume.mjs /path/to/resume.docx
 *
 * Output: resume.json in the same directory as the input file.
 */

import { resolve, dirname, basename, extname } from "path";
import { writeFileSync } from "fs";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const mammoth = require("mammoth");

const inputPath = process.argv[2];

if (!inputPath) {
  console.error("Usage: node --env-file=.env scripts/docx-to-json-resume.mjs <path-to-resume.docx>");
  process.exit(1);
}

const apiKey = process.env.LLM_API_KEY;
const baseUrl = (process.env.LLM_BASE_URL ?? "https://api.x.ai").replace(/\/$/, "");
const model = process.env.MODEL ?? "grok-4-1-fast-reasoning";

if (!apiKey) {
  console.error("Error: LLM_API_KEY is not set. Run with --env-file=.env or set the variable.");
  process.exit(1);
}

// ── 1. Extract text from docx ─────────────────────────────────────────────────
console.log(`Extracting text from: ${inputPath}`);
const absolutePath = resolve(inputPath);
const { value: resumeText } = await mammoth.extractRawText({ path: absolutePath });

if (!resumeText.trim()) {
  console.error("Error: No text could be extracted from the document.");
  process.exit(1);
}

console.log(`Extracted ${resumeText.length} characters. Sending to ${model}...`);

// ── 2. Call LLM to structure into JSON Resume format ──────────────────────────
const systemPrompt = `You are a resume parser. Convert the raw resume text provided by the user into valid JSON that strictly follows the JSON Resume schema (https://jsonresume.org/schema/).

The JSON Resume schema structure:
{
  "basics": {
    "name": "string",
    "label": "string (job title/headline)",
    "email": "string",
    "phone": "string",
    "url": "string (personal website)",
    "summary": "string",
    "location": { "address": "", "city": "", "region": "", "postalCode": "", "countryCode": "" },
    "profiles": [{ "network": "", "username": "", "url": "" }]
  },
  "work": [{
    "name": "company name",
    "position": "job title",
    "url": "string",
    "startDate": "YYYY-MM-DD",
    "endDate": "YYYY-MM-DD or omit if current",
    "summary": "string",
    "highlights": ["string"]
  }],
  "education": [{
    "institution": "string",
    "url": "string",
    "area": "field of study",
    "studyType": "Bachelor/Master/etc",
    "startDate": "YYYY-MM-DD",
    "endDate": "YYYY-MM-DD",
    "score": "GPA or grade",
    "courses": ["string"]
  }],
  "skills": [{ "name": "string", "level": "string", "keywords": ["string"] }],
  "languages": [{ "language": "string", "fluency": "string" }],
  "projects": [{
    "name": "string",
    "description": "string",
    "highlights": ["string"],
    "keywords": ["string"],
    "startDate": "YYYY-MM-DD",
    "endDate": "YYYY-MM-DD",
    "url": "string",
    "roles": ["string"]
  }],
  "awards": [{ "title": "", "date": "", "awarder": "", "summary": "" }],
  "certificates": [{ "name": "", "date": "", "issuer": "", "url": "" }],
  "publications": [{ "name": "", "publisher": "", "releaseDate": "", "url": "", "summary": "" }],
  "volunteer": [{ "organization": "", "position": "", "url": "", "startDate": "", "endDate": "", "summary": "", "highlights": [] }],
  "interests": [{ "name": "", "keywords": [] }],
  "references": [{ "name": "", "reference": "" }]
}

Rules:
- Omit sections that have no data rather than including empty arrays.
- Use ISO date format YYYY-MM-DD where possible; if only year is known use YYYY-01-01.
- Return ONLY valid JSON with no markdown fences, explanations, or extra text.`;

const response = await fetch(`${baseUrl}/v1/chat/completions`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "Authorization": `Bearer ${apiKey}`,
  },
  body: JSON.stringify({
    model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: resumeText },
    ],
    temperature: 0.1,
    response_format: { type: "json_object" },
  }),
});

if (!response.ok) {
  const body = await response.text();
  console.error(`API error ${response.status}: ${body}`);
  process.exit(1);
}

const data = await response.json();
const content = data.choices?.[0]?.message?.content;

if (!content) {
  console.error("Error: Empty response from API.");
  process.exit(1);
}

// ── 3. Parse and write output ─────────────────────────────────────────────────
let parsed;
try {
  parsed = JSON.parse(content);
} catch {
  console.error("Error: API returned invalid JSON:");
  console.error(content);
  process.exit(1);
}

const outputDir = dirname(absolutePath);
const outputName = basename(inputPath, extname(inputPath)) + ".json";
const outputPath = resolve(outputDir, outputName);

writeFileSync(outputPath, JSON.stringify(parsed, null, 2), "utf8");

console.log(`\nDone! JSON Resume written to:\n  ${outputPath}`);
console.log("\nNext: Import this file into RxResume → New Resume → Import → JSON Resume");
