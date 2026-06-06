function prettyJson(data) {
  return JSON.stringify(data, null, 2);
}

function parseInput(raw) {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  try {
    return JSON.parse(trimmed);
  } catch {
    return trimmed;
  }
}

const healthButton = document.getElementById("healthButton");
const healthOutput = document.getElementById("healthOutput");
const runForm = document.getElementById("runForm");
const runOutput = document.getElementById("runOutput");

healthButton.addEventListener("click", async () => {
  healthOutput.textContent = "Checking...";
  try {
    const response = await fetch("/health");
    const payload = await response.json();
    healthOutput.textContent = prettyJson(payload);
  } catch (error) {
    healthOutput.textContent = `Error: ${error.message}`;
  }
});

runForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const experimentId = document.getElementById("experimentId").value.trim();
  const rawInput = document.getElementById("input").value;

  runOutput.textContent = "Running...";

  try {
    const response = await fetch("/run", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        experimentId,
        input: parseInput(rawInput)
      })
    });

    const payload = await response.json();
    runOutput.textContent = prettyJson(payload);
  } catch (error) {
    runOutput.textContent = `Error: ${error.message}`;
  }
});
