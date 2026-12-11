.PHONY: build test serve deploy

PORT ?= 8000
WRANGLER := npx --yes wrangler@4.170.0

build: .build/font-tools.ready
	sh scripts/build-wasm.sh
	python3 scripts/build-vision.py
	.build/venv/bin/python scripts/build-site.py

.build/font-tools.ready: scripts/font-requirements.txt
	python3 -m venv .build/venv
	.build/venv/bin/python -m pip install --disable-pip-version-check -r $<
	touch $@

test: build
	cargo test --manifest-path engine/Cargo.toml --locked --target-dir .build/target
	node tests/score.test.mjs
	node tests/photo-draft.test.mjs
	node tests/photo-crop.test.mjs
	node tests/recognition-worker.test.mjs

serve: build
	python3 -m http.server $(PORT) --bind 127.0.0.1 --directory dist

deploy: build
	$(WRANGLER) deploy $(DEPLOY_FLAGS)
