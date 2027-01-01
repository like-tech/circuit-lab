# Circuit Lab

浏览器本地运行的模拟电路编辑与仿真网站。纯静态，使用 ngspice WASM；支持原理图编辑、LTspice `.asc` 导入、Multisim `.ms14` 原图预览与可编辑转换、大类元件库、自定义 `.lib/.sub` 模型，以及 X-T 逐步波形。

**仓库名：`circuit-lab`**  
**发布地址：`https://<你的GitHub用户名>.github.io/circuit-lab/`**

这个仓库已经按 GitHub Pages 项目站点配置好：

- `vite.config.ts` 中 `base: '/circuit-lab/'`
- Service Worker 的预缓存、作用域和控制通道使用 `/circuit-lab/`
- 首页、编辑器、旧网表实验台的跳转和图标使用 `import.meta.env.BASE_URL`
- `public/manifest.webmanifest` 使用相对 `start_url`、`scope` 和图标
- `.github/workflows/deploy.yml` 会自动构建并部署到 GitHub Pages

## 本地运行

要求：Node.js 24、pnpm 11。

```bash
pnpm install
pnpm dev        # http://127.0.0.1:5173/circuit-lab/
pnpm build      # 生成 dist/
pnpm preview    # http://127.0.0.1:4173/circuit-lab/
```

`pnpm build` 会依次执行：

1. `tsc --noEmit`
2. `vite build`
3. `node scripts/build-sw.mjs`，生成带完整预缓存清单的 Service Worker

## 发布到 GitHub Pages

### 1. 创建仓库

在 GitHub 新建一个 **public** 仓库，名字必须是：

```text
circuit-lab
```

如果打算使用私有仓库，GitHub Pages 是否可用取决于你的 GitHub 套餐。

### 2. 上传本目录内容

上传的是**本目录里的所有文件和文件夹**，不要外面再套一层 `circuit-lab/` 或 `circuit-lab-github-repo/`。

推荐用 Git：

```bash
git init
git branch -M main
git add .
git commit -m "Deploy Circuit Lab"
git remote add origin https://github.com/<你的用户名>/circuit-lab.git
git push -u origin main
```

如果仓库已经存在，可以先 clone 空仓库，再把本目录内容复制进去。

注意：`.github` 是隐藏目录。用 GitHub 网页的 “Add file → Upload files” 时，请确认 `.github/workflows/deploy.yml` 也被上传；更推荐 Git 或 GitHub Desktop。

### 3. 开启 GitHub Pages

进入仓库：

```text
Settings → Pages → Build and deployment
```

把 **Source** 选择为：

```text
GitHub Actions
```

### 4. 等待自动部署

把代码推送到 `main` 后，进入仓库的 `Actions` 页面，等待：

```text
Deploy Circuit Lab to GitHub Pages
```

执行完成。它包含两个 job：

- `build`：安装依赖、构建 `dist/`
- `deploy`：把 `dist/` 发布到 GitHub Pages

### 5. 打开网站

```text
https://<你的GitHub用户名>.github.io/circuit-lab/
```

以后每次推送到 `main` 都会自动重新发布。

## 工作流内容

```yaml
name: Deploy Circuit Lab to GitHub Pages

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: true

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with:
          version: 11.28.5
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: pnpm
          cache-dependency-path: pnpm-lock.yaml
      - run: pnpm install --frozen-lockfile
      - run: pnpm build
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with:
          path: dist

  deploy:
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    runs-on: ubuntu-latest
    needs: build
    steps:
      - id: deployment
        uses: actions/deploy-pages@v4
```

`public/.nojekyll` 已包含在构建产物中，避免 GitHub Pages 使用 Jekyll 处理静态文件。

## 如果仓库名或域名不同

当前默认的 base 是：

```text
/circuit-lab/
```

如果改用根域名或其他仓库名，需要同步修改：

- `vite.config.ts` 的 `base`
- `scripts/build-sw.mjs` 的 `BASE`

如果使用自定义域名并让网站位于根路径，base 应改成：

```text
/
```

## 关于隐私

这个发布包**不包含**：

- `test-fixtures/`，因此不会公开测试用的 `.ms14` 文件
- `docs/`、`refs/`、`artifacts/`
- `node_modules/`、`dist/`

如果之后把完整开发目录的测试样本一起推送到公开仓库，请先确认其中的 `.ms14` 文件可以公开。

## License / 第三方

`LICENSES/zlib.txt` 保留 Multisim PKWare DCL 解压算法相关许可说明。ngspice WASM、React 等依赖的许可见各自 npm 包。
