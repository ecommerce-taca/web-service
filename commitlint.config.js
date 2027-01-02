export default {
  extends: ['@commitlint/config-conventional'],
  ignores: [
    (commit) => /^Merge\b/i.test(commit) || /^merge:\s/i.test(commit),
  ],
  rules: {
    'type-enum': [
      2,
      'always',
      [
        'feat',
        'fix',
        'docs',
        'chore',
        'style',
        'refactor',
        'ci',
        'test',
        'revert',
        'perf'
      ],
    ],
  },
};
