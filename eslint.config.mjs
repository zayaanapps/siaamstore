import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'dev-dist/**/*', 'node_modules/**/*', 'app/**/*', 'android-webview/**/*']
  },
  firebaseRulesPlugin.configs['flat/recommended']
];
