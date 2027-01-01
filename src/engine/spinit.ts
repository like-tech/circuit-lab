/**
 * Minimal ngspice initialization file for the browser build.
 * Kept as application code so the engine loads deterministically offline.
 */
export const SPINIT = `* ngspice init for Circuit Lab
alias exit quit
alias acct rusage all
set x11lineararcs
set num_threads=1
unset osdi_enabled
`;
