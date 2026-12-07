export default {
  project: 'warden-base',
  identityProject: 'warden',
  orgDefault: 'create-scratch',
  protectedOrgs: { aliases: ['warden-gate'], env: 'WARDEN_GATE_ORG' },
  release: {
    requiredScenarios: ['install-smoke', 'install-upgrade', 'ledger-lifecycle', 'install-security'],
    securityType: 'AdminsOnly',
  },
  hooks: { context: './scripts/org/lib/context.mjs' },
};
