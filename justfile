# Raccourcis de développement (optionnel : https://github.com/casey/just).
# Sans `just`, utilisez les commandes écrites à droite de chaque recette.

default:
    @just --list

# Installer les dépendances npm (frontend + CLI Tauri)
install:
    npm install

# Lancer l'application en mode développement (ouvre la fenêtre)
dev:
    npm run dev

# Produire l'installateur de votre système
build:
    npm run build

# Formater tout le code
fmt:
    cargo fmt --all
    npm run format

# Tous les contrôles qualité
check: lint test
    cargo xtask all
    npm run check

lint:
    cargo fmt --all -- --check
    cargo clippy --workspace --all-targets -- -D warnings
    npm run lint

test:
    cargo test --workspace
    npm run test

# Sécurité des dépendances (nécessite : cargo install cargo-deny cargo-audit --locked)
audit:
    cargo deny check
    cargo audit

# Équivalents Docker
docker-check:
    docker compose run --rm rust
    docker compose run --rm frontend
