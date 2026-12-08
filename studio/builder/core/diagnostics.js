/**
 * Structured diagnostics shared by all Studio builders.
 * Severity: error | warning | info
 */

export function diagnostic({
  code,
  message,
  path = '$',
  severity = 'error',
  source = 'studio',
  details
}) {
  return {
    code,
    message,
    path,
    severity,
    source,
    ...(details === undefined ? {} : { details })
  };
}

export function summarizeDiagnostics(diagnostics = []) {
  return diagnostics.reduce((summary, item) => {
    summary[item.severity] = (summary[item.severity] || 0) + 1;
    return summary;
  }, { error: 0, warning: 0, info: 0 });
}

export function validationResult(diagnostics = []) {
  return {
    valid: !diagnostics.some(item => item.severity === 'error'),
    diagnostics,
    summary: summarizeDiagnostics(diagnostics)
  };
}
