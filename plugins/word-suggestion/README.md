# Module WASI de suggestion

Le bureau distribue le module **suggest.wasm** compilé à partir de **main.rs**. Wasmtime doit être accessible au lancement du bureau. Le contrat de cet exemple emploie une entrée UTF-8 sur stdin et une suggestion UTF-8 sur stdout. Une sortie vide indique que le contexte ne contient aucun exemple utilisable.

Depuis la racine du projet, dans Git Bash, après l’installation complète :

```bash
printf '%s' 'le résultat puis le résultat et le' | bash scripts/plugin.sh plugins/word-suggestion/suggest.wasm
```

Le résultat attendu est **résultat**. Pour reconstruire le module après modification :

```bash
rustup target add wasm32-wasip1 --toolchain 1.95.0-x86_64-pc-windows-msvc
rustc +1.95.0-x86_64-pc-windows-msvc --target wasm32-wasip1 -O -C strip=symbols plugins/word-suggestion/main.rs -o plugins/word-suggestion/suggest.wasm
```

Relancez la construction du bureau pour embarquer le nouveau module. Un autre module respectant ce contrat peut être essayé indépendamment avec **scripts/plugin.sh**.
