type WorkerName = "java" | "python";

interface NormalizeReply {
  ok: true;
  worker: WorkerName;
  text: string;
}

interface ErrorReply {
  ok: false;
  error: string;
}

const input = document.querySelector<HTMLTextAreaElement>("#text");
const worker = document.querySelector<HTMLSelectElement>("#worker");
const button = document.querySelector<HTMLButtonElement>("#submit");
const output = document.querySelector<HTMLOutputElement>("#result");

if (!input || !worker || !button || !output) {
  throw new Error("The polyglot starter page is missing a required control.");
}

async function normalize(text: string, selectedWorker: WorkerName): Promise<NormalizeReply> {
  const response = await fetch("/api/normalize", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text, worker: selectedWorker }),
  });
  const body = (await response.json()) as NormalizeReply | ErrorReply;
  if (!response.ok || !body.ok) throw new Error(body.ok ? `Request failed (${response.status})` : body.error);
  return body;
}

button.addEventListener("click", async () => {
  button.disabled = true;
  output.textContent = "Working…";
  try {
    const result = await normalize(input.value, worker.value as WorkerName);
    output.textContent = `${result.worker}: ${result.text}`;
  } catch (error) {
    output.textContent = error instanceof Error ? error.message : "Request failed.";
  } finally {
    button.disabled = false;
  }
});
