import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

export function readWorkflow(path) {
  return parse(readFileSync(path, 'utf8'));
}

export function workflowStep(workflow, jobName, stepName) {
  const job = workflow.jobs?.[jobName];
  if (!job) throw new Error(`Workflow job ${jobName} is missing`);
  const step = job.steps?.find((entry) => entry.name === stepName);
  if (!step) throw new Error(`Step ${stepName} is missing from job ${jobName}`);
  return step;
}

export function stepRun(workflow, jobName, stepName) {
  const { run } = workflowStep(workflow, jobName, stepName);
  if (typeof run !== 'string') throw new Error(`Step ${stepName} in job ${jobName} has no run script`);
  return run;
}
