// Compatibility rejection only. The code-execution research runtime is retired.
const retired = setting => {
  throw new Error(`${setting} is no longer supported: code-execution research is closed. Remove the setting and use ordinary browser tools.`);
};

export function assertOrdinaryExecution(config = {}, env = process.env) {
  const execution = config?.execution;
  if (execution !== undefined) {
    if (!execution || typeof execution !== 'object' || Array.isArray(execution)) retired('execution');
    if (execution.strategy !== undefined && execution.strategy !== 'tools') retired('execution.strategy');
    if (Object.keys(execution).some(key => key !== 'strategy')) retired('experimental execution configuration');
  }
  if (env.TESTRONAUT_EXECUTION_STRATEGY && env.TESTRONAUT_EXECUTION_STRATEGY !== 'tools') retired('TESTRONAUT_EXECUTION_STRATEGY');
  // Exact retired keys only: JEV and other experiment metadata remain independent.
  for (const key of ['TESTRONAUT_EXECUTION_ORIGINS', 'TESTRONAUT_EXPERIMENT_EVIDENCE_DIR', 'TESTRONAUT_CONTINUITY_DIR', 'TESTRONAUT_REQUEST_TRACE']) {
    if (env[key]) retired(key);
  }
  for (const key of ['TESTRONAUT_EXPERIMENT_COMPACT_FIRST', 'TESTRONAUT_EXPERIMENT_AGGREGATION']) {
    if (env[key] && env[key] !== '0') retired(key);
  }
  if (env.TESTRONAUT_EXPERIMENT_EVIDENCE_CONTINUITY && env.TESTRONAUT_EXPERIMENT_EVIDENCE_CONTINUITY !== 'off') retired('TESTRONAUT_EXPERIMENT_EVIDENCE_CONTINUITY');
}

export function ordinaryExecutionArgs(args, env = process.env) {
  assertOrdinaryExecution({}, env);
  const result = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg !== '--execution-strategy' && !arg.startsWith('--execution-strategy=')) { result.push(arg); continue; }
    const value = arg === '--execution-strategy' ? args[++i] : arg.slice('--execution-strategy='.length);
    if (value !== 'tools') retired('--execution-strategy');
  }
  return result;
}
