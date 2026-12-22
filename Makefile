.DEFAULT_GOAL := help

PNPM ?= pnpm
CARGO ?= cargo

.PHONY: help install dev web build build-tauri bundle check test test-web test-rust fmt clean

help: ## Muestra los comandos disponibles
	@awk 'BEGIN {FS = ":.*##"; printf "\n\033[1mKeoH Game Suite Launcher\033[0m\n\n"} /^[a-zA-Z0-9_-]+:.*?##/ { printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2 } END { printf "\n" }' $(MAKEFILE_LIST)

install: ## Instala dependencias JS/TS con pnpm
	$(PNPM) install

dev: ## Arranca el launcher de escritorio Tauri en modo desarrollo
	$(PNPM) run tauri:dev

web: ## Arranca solo el frontend Angular en http://localhost:1430 (con datos mock)
	$(PNPM) start

build: ## Compila el frontend Angular para producción
	$(PNPM) run build

build-tauri: ## Compila el launcher nativo con Tauri
	$(PNPM) run tauri:build

bundle: ## Genera paquetes Linux (.deb, .rpm, .AppImage)
	$(PNPM) run tauri:build -- --bundles deb,rpm,appimage

check: ## Verifica el backend Rust (cargo check)
	cd src-tauri && $(CARGO) check

test: test-web test-rust ## Ejecuta tests de Angular (Vitest) y Rust (cargo test)

test-web: ## Ejecuta los tests unitarios del frontend
	$(PNPM) run test:ci

test-rust: ## Ejecuta los tests unitarios del core Rust
	cd src-tauri && $(CARGO) test

fmt: ## Formatea Rust y TypeScript/HTML/CSS
	cd src-tauri && $(CARGO) fmt --all
	$(PNPM) exec prettier --write "src/**/*.{ts,html,css}"

clean: ## Limpia artefactos compilados
	rm -rf dist .angular coverage
	cd src-tauri && $(CARGO) clean
