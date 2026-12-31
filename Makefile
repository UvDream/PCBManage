.PHONY: help dev build publish publish-minor publish-major

TYPE ?= patch
VERSION ?=

help:
	@echo "常用命令:"
	@echo "  make dev             启动 Tauri 开发模式"
	@echo "  make build           本地构建 Tauri 应用"
	@echo "  make publish         自动递增 patch 版本号 (x.y.z -> x.y.z+1) 并提交、打 tag、推送发版"
	@echo "  make publish-minor   自动递增 minor 版本号 (x.y.z -> x.y+1.0) 并推送发版"
	@echo "  make publish-major   自动递增 major 版本号 (x.y.z -> x+1.0.0) 并推送发版"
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
	NEW_VER=$$(node -e ' \
		const fs = require("fs"); \
		const pkg = JSON.parse(fs.readFileSync("package.json", "utf8")); \
		const cur = String(pkg.version || "1.0.0").trim(); \
		const explicit = process.argv[1]; \
		const type = process.argv[2] || "patch"; \
		let next = explicit; \
		if (!next) { \
			const m = cur.match(/^(\d+)\.(\d+)\.(\d+)/); \
			if (!m) { console.error("无法解析版本号: " + cur); process.exit(1); } \
			let [maj, min, pat] = m.slice(1).map(Number); \
			if (type === "major") { maj++; min = 0; pat = 0; } \
			else if (type === "minor") { min++; pat = 0; } \
			else if (type === "patch") { pat++; } \
			else { console.error("不支持的 TYPE: " + type + "（可选 patch / minor / major）"); process.exit(1); } \
			next = `${maj}.${min}.${pat}`; \
		} else if (!/^\d+\.\d+\.\d+([-.][0-9A-Za-z.]+)?$/.test(next)) { \
			console.error("版本号格式不正确: " + next); process.exit(1); \
		} \
		pkg.version = next; \
		fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n"); \
		const tauriConfPath = "src-tauri/tauri.conf.json"; \
		const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, "utf8")); \
		tauriConf.version = next; \
		fs.writeFileSync(tauriConfPath, JSON.stringify(tauriConf, null, 2) + "\n"); \
		const cargoPath = "src-tauri/Cargo.toml"; \
		let cargo = fs.readFileSync(cargoPath, "utf8"); \
		const updatedCargo = cargo.replace(/(\[package\][\s\S]*?\nversion\s*=\s*")[^"]+(")/, `$$1${next}$$2`); \
		if (updatedCargo === cargo) { console.error("未能在 src-tauri/Cargo.toml 中找到 [package] version"); process.exit(1); } \
		fs.writeFileSync(cargoPath, updatedCargo); \
		process.stdout.write(next); \
	' "$(VERSION)" "$(TYPE)"); \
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
