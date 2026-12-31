.PHONY: help dev build publish publish-minor publish-major

TYPE ?= patch
VERSION ?=

help:
	@echo "常用命令:"
	@echo "  make dev                    启动 Tauri 开发模式"
	@echo "  make build                  本地构建 Tauri 应用"
	@echo "  make publish                自动递增 patch 版本号 (x.y.z -> x.y.z+1) 并提交、打 tag、推送发版"
	@echo "  make publish-minor          自动递增 minor 版本号 (x.y.z -> x.y+1.0) 并推送发版"
	@echo "  make publish-major          自动递增 major 版本号 (x.y.z -> x+1.0.0) 并推送发版"
	@echo "  make publish VERSION=1.2.3  指定版本号发版"

dev:
	npm run tauri:dev

build:
	npm run tauri:build

publish-minor:
	@$(MAKE) publish TYPE=minor

publish-major:
	@$(MAKE) publish TYPE=major

publish:
	@set -e; \
	if [ -n "$$(git status --porcelain)" ]; then \
		echo "❌ 工作区有未提交的改动，请先 commit 或 stash 后再执行 make publish"; \
		git status -s; \
		exit 1; \
	fi; \
	BRANCH=$$(git branch --show-current); \
	if [ -z "$$BRANCH" ]; then \
		echo "❌ 当前处于 detached HEAD 状态，请先切换到分支"; \
		exit 1; \
	fi; \
	NEW_VER=$$(node scripts/bump-version.mjs "$(VERSION)" "$(TYPE)"); \
	TAG="v$$NEW_VER"; \
	if git rev-parse "$$TAG" >/dev/null 2>&1; then \
		echo "❌ 标签 $$TAG 已存在"; \
		git checkout -- package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml; \
		exit 1; \
	fi; \
	echo "🚀 准备发布 $$TAG (分支: $$BRANCH) ..."; \
	git add package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml; \
	git commit -m "chore(release): $$TAG"; \
	git tag "$$TAG"; \
	git push origin "$$BRANCH" && git push origin "$$TAG"; \
	echo "✅ 已推送 $$TAG，GitHub Actions 正在自动构建并发布！"
