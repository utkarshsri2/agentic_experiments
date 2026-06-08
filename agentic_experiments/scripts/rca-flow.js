#!/usr/bin/env node

const { RcaWorkflowService } = require("../backend/src/rcaWorkflowService");

function parseArg(flag, fallback) {
  const index = process.argv.indexOf(flag);
  if (index === -1 || index + 1 >= process.argv.length) {
    return fallback;
  }

  return process.argv[index + 1];
}

async function main() {
  const command = process.argv[2] || "sync";
  const service = new RcaWorkflowService();

  if (command === "state") {
    process.stdout.write(`${JSON.stringify(service.getDashboardState(), null, 2)}\n`);
    return;
  }

  const syncResult = await service.syncTickets({
    sources: parseArg("--sources", "jira,snow"),
    priorities: parseArg("--priorities", "P1,P2"),
    limit: parseArg("--limit", "8")
  });

  if (command === "sync") {
    process.stdout.write(`${JSON.stringify(syncResult, null, 2)}\n`);
    return;
  }

  if (command === "demo") {
    const [ticket] = syncResult.tickets;
    if (!ticket) {
      throw new Error("No tickets were returned from the sync step.");
    }

    const workflow = service.createWorkflow({ ticket });
    const updated = service.updateWorkflow(workflow.id, {
      rootCause: "Configuration drift caused the incident.",
      contributingFactors: "Alert threshold was too high and ownership was unclear.",
      correctiveActions: "Lower thresholds, add ownership labels, and review runbook gaps.",
      validationPlan: "Confirm alerting and document the fix in the RCA workflow.",
      evidence: ["incident timeline", "support logs"],
      completionPercent: 60,
      owner: "RCA owner"
    });
    service.createRcaPage(updated.id, { target: "confluence" });
    service.createKbArticle(updated.id);
    const completed = service.completeWorkflow(updated.id);
    process.stdout.write(`${JSON.stringify(completed, null, 2)}\n`);
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});