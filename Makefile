# =============================================================================
# Makefile - AiHarness
# Tous les tests s'exécutent dans un conteneur Docker.
# Ne jamais exécuter les tests directement sur l'hôte.
# =============================================================================

# Variables
PROJECT_NAME       := ai-harness
IMAGE_TEST         := $(PROJECT_NAME):test-latest
IMAGE_PROD         := $(PROJECT_NAME):prod-latest
RUN_ID             := $(shell date +%s%N)
IMAGE_TEST_RUN     := $(IMAGE_TEST)-run-$(RUN_ID)
IMAGE_TYPECHECK    := $(IMAGE_TEST)-typecheck-$(RUN_ID)
CONTAINER_PREFIX   := aiharness-test
PROD_CONTAINER     ?= $(PROJECT_NAME)-prod
PROD_DATA_VOLUME   ?= $(PROJECT_NAME)-data
PROD_BIND_ADDRESS  ?= 127.0.0.1
PROD_PORT          ?= 3080
PROD_DOCKER_ARGS   ?=
E2E_DOCKER_ARGS    ?= --shm-size=1g
COVERAGE_INPUT    ?= coverage-input
COVERAGE_OUTPUT   ?= coverage-results

# Couleurs pour le terminal
GREEN  := \033[0;32m
YELLOW := \033[1;33m
RED    := \033[0;31m
NC     := \033[0m # No Color

# =============================================================================
# AIDE
# =============================================================================
.PHONY: help
help: ## Afficher cette aide
	@echo "========================================"
	@echo "  AiHarness - Makefile d'aide"
	@echo "========================================"
	@echo ""
	@echo "Commandes disponibles :"
	@echo ""
	@echo "  $(GREEN)Tests (toujours dans Docker)$(NC)"
	@echo "    make test              Suite Vitest complète (source/API/processus/émis/installé)"
	@echo "    make test-lane LANE=source|http|emitted|process|installed"
	@echo "    make test-controls CONTROL=packaging|build|baseline|demo|architecture|desktop"
	@echo "    make test-watch        Lancer les tests en mode watch"
	@echo "    make test-coverage     Lancer les tests avec couverture"
	@echo "    make test-parity       Lancer les contrats CLI/JSON/RPC/session/extension/SDK"
	@echo "    make test-architecture Vérifier couches, cycles et exports internes"
	@echo "    make test-e2e          Lancer les tests e2e (Playwright)"
	@echo "    make replay-ci         Rejouer un shard CI sur une image Docker immuable"
	@echo "    make test-accessibility  Tester Chromium fenêtré, zoom natif et Orca"
	@echo "    make typecheck         Vérifier les types TypeScript"
	@echo ""
	@echo "  $(GREEN)Images Docker$(NC)"
	@echo "    make build-test        Construire l'image de test"
	@echo "    make build-prod        Construire l'image de production"
	@echo "    make build             Construire toutes les images"
	@echo ""
	@echo "  $(GREEN)Production$(NC)"
	@echo "    make run-prod          Construire et lancer le conteneur de production"
	@echo "    make shell-prod        Ouvrir Bash dans le conteneur de production"
	@echo ""
	@echo "  $(GREEN)Nettoyage$(NC)"
	@echo "    make clean-images      Supprimer les images Docker"
	@echo "    make clean-containers  Supprimer les conteneurs du projet"
	@echo "    make clean             Nettoyage complet (images + conteneurs)"
	@echo ""
	@echo "  $(GREEN)Utilitaires$(NC)"
	@echo "    make shell             Ouvrir un shell interactif (rebuild inclus)"
	@echo "    make lockfile          Régénérer package-lock.json dans Docker"
	@echo "    make info              Informations sur l'environnement Docker"
	@echo "    make lint-docs         Vérifier cibles, ancres et frontières de versioning des docs"
	@echo "    make sync-doc-screenshots  Copier les baselines visuelles documentées"

# =============================================================================
# IMAGES DOCKER
# =============================================================================

.PHONY: build-test build-prod build run-prod shell-prod clean-images clean-containers clean prepare-plantuml

prepare-plantuml: ## Acquérir une fois ou vérifier le JAR PlantUML épinglé
	bash .docker/prepare-plantuml.sh

build-test build-prod typecheck test test-lane test-controls test-watch test-coverage test-coverage-merge test-architecture test-parity test-e2e test-accessibility shell: prepare-plantuml

build-test: ## Construire l'image de test
	@printf "$(YELLOW)[BUILD] Construction de l'image de test...$(NC)\n"
	docker build -f .docker/Dockerfile.test \
		-t $(IMAGE_TEST) \
		--target test-runner \
		.

build-prod: ## Construire l'image de production
	@printf "$(YELLOW)[BUILD] Construction de l'image de production...$(NC)\n"
	docker build -f .docker/Dockerfile.prod \
		-t $(IMAGE_PROD) \
		--target prod \
		.

build: build-test build-prod ## Construire toutes les images

run-prod: build-prod ## Construire et lancer le conteneur de production en arrière-plan
	@printf "$(GREEN)[PROD] Lancement du conteneur de production...$(NC)\n"
	@docker rm -f $(PROD_CONTAINER) >/dev/null 2>&1 || true
	docker run --rm --detach \
		--name $(PROD_CONTAINER) \
		--publish $(PROD_BIND_ADDRESS):$(PROD_PORT):3080 \
		--volume $(PROD_DATA_VOLUME):/app/.ai-harness $(PROD_DOCKER_ARGS) \
		$(IMAGE_PROD)
	@printf "$(GREEN)[PROD] Application disponible sur http://$(PROD_BIND_ADDRESS):$(PROD_PORT)$(NC)\n"

shell-prod: ## Ouvrir Bash dans le conteneur de production en cours d'exécution
	@if [ "$$(docker inspect --format '{{.State.Running}}' $(PROD_CONTAINER) 2>/dev/null)" != "true" ]; then \
		printf "$(RED)[ERREUR] Le conteneur $(PROD_CONTAINER) n'est pas en cours d'exécution. Lancez d'abord 'make run-prod'.$(NC)\n"; \
		exit 1; \
	fi
	docker exec -it $(PROD_CONTAINER) bash

clean-images: ## Supprimer les images Docker du projet
	@printf "$(YELLOW)[CLEAN] Suppression des images...$(NC)\n"
	-docker rmi $(IMAGE_TEST) 2>/dev/null || true
	-docker rmi $(IMAGE_PROD) 2>/dev/null || true

clean-containers: ## Supprimer les conteneurs du projet
	@printf "$(YELLOW)[CLEAN] Suppression des conteneurs...$(NC)\n"
	docker rm -f $(PROD_CONTAINER) 2>/dev/null || true
	docker rm -f $$(docker ps -aq --filter "ancestor=$(IMAGE_TEST)" 2>/dev/null) || true

clean: clean-containers clean-images ## Nettoyage complet (images + conteneurs)

# =============================================================================
# CONTRATS VITEST (source, HTTP/API, processus, émis et installé)
# =============================================================================

.PHONY: test test-lane test-controls test-watch test-coverage test-parity test-architecture typecheck

typecheck: ## Vérifier les types TypeScript dans Docker (rebuild inclus)
	@printf "$(GREEN)[TYPECHECK] Build de l'image + vérification TypeScript...$(NC)\n"
	docker build -f .docker/Dockerfile.test \
		--target test-runner \
		-t $(IMAGE_TYPECHECK) \
		.
	docker run --rm \
		--name $(CONTAINER_PREFIX)-typecheck-$(RUN_ID) \
		-e CI=true \
		$(IMAGE_TYPECHECK) \
		npm run typecheck

test: ## Lancer toute la suite Vitest dans Docker (pas seulement des unités rapides)
	@printf "$(GREEN)[TEST] Build de l'image + exécution des tests...$(NC)\n"
	docker build -f .docker/Dockerfile.test \
		--target test-runner \
		-t $(IMAGE_TEST_RUN) \
		.
	bash .docker/run-unit.sh $(IMAGE_TEST_RUN) \
		$(CONTAINER_PREFIX)-unit-$(RUN_ID) \
		unit-test-results/$(RUN_ID) $(TEST_ARGS)

test-lane: ## Sélectionner une famille Vitest exhaustive dans Docker
	@case "$(LANE)" in source|http|emitted|process|installed) ;; *) echo 'LANE invalide' >&2; exit 2 ;; esac
	docker build -f .docker/Dockerfile.test --target test-runner -t $(IMAGE_TEST_RUN) .
	bash .docker/run-unit.sh $(IMAGE_TEST_RUN) \
		$(CONTAINER_PREFIX)-lane-$(LANE)-$(RUN_ID) \
		unit-test-results/lane-$(LANE)-$(RUN_ID) --config=vitest.lanes.config.ts --project=$(LANE)

test-controls: ## Sélectionner les contrôles Node, sans les confondre avec Vitest
	@case "$(CONTROL)" in packaging|build|baseline|demo|architecture|desktop) ;; *) echo 'CONTROL invalide' >&2; exit 2 ;; esac
	docker build -f .docker/Dockerfile.test --target test-runner -t $(IMAGE_TEST_RUN) .
	docker run --rm $(IMAGE_TEST_RUN) node .docker/test-lanes.mjs node $(CONTROL)

test-watch: ## Lancer les tests en mode watch dans Docker (rebuild inclus)
	@printf "$(GREEN)[TEST] Mode watch...$(NC)\n"
	docker build -f .docker/Dockerfile.test \
		--target test-runner \
		-t $(IMAGE_TEST_RUN) \
		.
	docker run --rm --init -it \
		--name $(CONTAINER_PREFIX)-unit-watch-$(RUN_ID) \
		-e CI=true \
		$(IMAGE_TEST_RUN) \
		npm run test:watch

test-coverage: ## Lancer les tests avec couverture dans Docker (rebuild inclus)
	@printf "$(GREEN)[TEST] Tests avec couverture...$(NC)\n"
	docker build -f .docker/Dockerfile.test \
		--target test-runner \
		-t $(IMAGE_TEST_RUN) \
		.
	bash .docker/run-unit.sh $(IMAGE_TEST_RUN) \
		$(CONTAINER_PREFIX)-unit-cov-$(RUN_ID) \
		unit-test-results/coverage-$(RUN_ID) --coverage

.PHONY: test-coverage-merge
test-coverage-merge: ## Fusionner les partitions instrumentées sans rejouer leurs tests
	docker build -f .docker/Dockerfile.test --target test-runner -t $(IMAGE_TEST_RUN) .
	bash .docker/run-coverage-merge.sh $(IMAGE_TEST_RUN) \
		$(CONTAINER_PREFIX)-coverage-merge-$(RUN_ID) $(COVERAGE_INPUT) $(COVERAGE_OUTPUT)

test-architecture: ## Vérifier les frontières architecturales dans Docker
	docker build -f .docker/Dockerfile.test \
		--target test-runner \
		-t $(IMAGE_TEST_RUN) \
		.
	docker run --rm --network none \
		--name $(CONTAINER_PREFIX)-architecture-$(RUN_ID) \
		-e CI=true \
		$(IMAGE_TEST_RUN) \
		npm run test:architecture

test-parity: ## Lancer le harnais de parité fonctionnelle dans Docker
	@printf "$(GREEN)[TEST] Contrats fonctionnels CLI/JSON/RPC/session/extension/SDK...$(NC)\n"
	docker build -f .docker/Dockerfile.test \
		--target test-runner \
		-t $(IMAGE_TEST_RUN) \
		.
	bash .docker/run-unit.sh $(IMAGE_TEST_RUN) \
		$(CONTAINER_PREFIX)-parity-$(RUN_ID) \
		unit-test-results/parity-$(RUN_ID) tests/functional-parity

# =============================================================================
# TESTS E2E (Playwright)
# =============================================================================

.PHONY: test-e2e test-accessibility replay-ci

replay-ci: ## Rejouer un shard CI avec REPLAY_LANE, REPLAY_SHARD et REPLAY_IMAGE
	bash .docker/replay-ci.sh

test-accessibility: ## Tester le bureau/lecteur d'écran isolé, hors suite headless
	bash .docker/accessibility/run-docker.sh

test-e2e: ## Lancer les tests e2e Playwright dans Docker (rebuild inclus)
	@printf "$(GREEN)[TEST] Exécution des tests e2e...$(NC)\n"
	@set -eu; \
		node .docker/e2e-artifacts.mjs --check-tools; \
		run_id=$$$$; \
		image="$(IMAGE_TEST)-run-$$run_id"; \
		container="$(CONTAINER_PREFIX)-e2e-$$run_id"; \
		created=0; \
		cleanup() { \
			status=$$?; \
			trap - EXIT; \
			set +e; \
			owned=""; [ "$$created" = 0 ] || owned="$$container"; \
			node .docker/e2e-artifacts.mjs "$$owned" "$$status"; \
			exported=$$?; \
			docker image rm "$$image" >/dev/null 2>&1 || true; \
			exit $$exported; \
		}; \
		trap cleanup EXIT; \
		rm -rf playwright-report test-results; \
		mkdir -p playwright-report test-results; \
		docker build -f .docker/Dockerfile.test \
			--target test-runner \
			-t "$$image" \
			.; \
		timing_env=""; \
		if [ "$${PERF_TIMING:-}" = 1 ]; then timing_env="-e PERF_TIMING=1"; fi; \
		docker create \
			--name "$$container" \
			-e CI=true -e "COVERAGE_CONTEXT=$${COVERAGE_CONTEXT:-}" $$timing_env \
			$(E2E_DOCKER_ARGS) \
			"$$image" \
			node .docker/run-e2e.mjs $(E2E_ARGS) >/dev/null; \
		created=1; \
		docker start --attach "$$container"

# =============================================================================
# UTILITAIRES
# =============================================================================

.PHONY: shell lockfile info

lockfile: ## Régénérer package-lock.json dans Docker
	@printf "$(GREEN)[LOCKFILE] Synchronisation de package-lock.json...$(NC)\n"
	rm -rf .lockfile-output
	docker build -f .docker/Dockerfile.lockfile \
		--target export \
		--output type=local,dest=.lockfile-output \
		.
	mv .lockfile-output/package-lock.json package-lock.json
	rm -rf .lockfile-output

shell: ## Ouvrir un shell interactif dans le conteneur (rebuild inclus)
	@printf "$(GREEN)[SHELL] Ouverture d'un shell interactif...$(NC)\n"
	docker build -f .docker/Dockerfile.test \
		--target test-runner \
		-t $(IMAGE_TEST_RUN) \
		.
	docker run --rm --init -it \
		--name $(CONTAINER_PREFIX)-shell-$(RUN_ID) \
		-e CI=true \
		$(IMAGE_TEST_RUN) \
		bash

info: ## Informations sur l'environnement Docker
	@printf "$(GREEN)[INFO] Environnement Docker :$(NC)\n"
	@echo ""
	@printf "  Version Docker   : " && docker --version || echo "(Docker non installé)"
	@printf "  Buildx           : " && docker buildx version || echo "(Buildx non disponible)"
	@printf "  Image test       : $(IMAGE_TEST)\n"
	@printf "  Image prod       : $(IMAGE_PROD)\n"
	@printf "  Conteneur prod   : $(PROD_CONTAINER)\n"
	@printf "  Port prod        : $(PROD_BIND_ADDRESS):$(PROD_PORT)\n"
	@printf "  Volume prod      : $(PROD_DATA_VOLUME)\n"
	@echo ""
	@if [ -f ".docker/Dockerfile.test" ]; then \
		printf "$(GREEN)  Dockerfile test  : OK$(NC)\n"; \
	else \
		printf "$(RED)  Dockerfile test  : MISSING$(NC)\n"; \
	fi
	@if [ -f ".docker/Dockerfile.prod" ]; then \
		printf "$(GREEN)  Dockerfile prod  : OK$(NC)\n"; \
	else \
		printf "$(RED)  Dockerfile prod  : MISSING$(NC)\n"; \
	fi

# =============================================================================
# DOCUMENTATION VALIDATION
# =============================================================================

.PHONY: lint-docs sync-doc-screenshots
lint-docs: ## Vérifier les cibles, ancres et frontières de versioning de la documentation
	@bash scripts/check-doc-versioning.sh docs --predictive || \
		(echo ""; echo "Fix documentation violations before committing."; exit 1)

sync-doc-screenshots: ## Copier les baselines Playwright utilisées par la documentation
	@bash scripts/sync-doc-screenshots.sh
