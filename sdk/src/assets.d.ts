// `import css from './view.css' with { type: 'text' }` gives the file's text; the build inlines it.
declare module '*.css' {
  const text: string;
  export default text;
}
