export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'scope-enum': [
      2,
      'always',
      [
        'ml',
        'data',
        'ai',
        'backend',
        'web',
        'contracts',
        'scripts',
        'ci',
        'docs',
        'tasks',
        'repo',
      ],
    ],
  },
};
