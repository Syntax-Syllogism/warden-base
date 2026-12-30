export default {
  project: 'warden-base',
  evidenceCli: '0.4.0',
  identityProject: 'warden',
  orgDefault: 'create-scratch',
  protectedOrgs: { aliases: ['warden-gate'], env: 'WARDEN_GATE_ORG' },
  release: {
    requiredScenarios: [
      'install-smoke',
      'install-upgrade',
      'ledger-lifecycle',
      'uninstall-removal',
      'install-security',
    ],
    scenarioGroups: [
      ['install-security', 'install-smoke', 'ledger-lifecycle', 'uninstall-removal'],
      ['install-upgrade'],
    ],
    securityType: 'AdminsOnly',
  },
  hooks: { context: './scripts/org/lib/context.mjs' },
};
