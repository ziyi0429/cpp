# Render 部署说明

1. 在 Render 创建一个新的 **Web Service**。
2. 将仓库连接到 Render：`ziyi0429/cpp`。
3. Runtime 选择 **Docker**。
4. 不要填写手动构建或启动命令；部署会使用仓库中的 `Dockerfile`。
5. 选择可用的免费或付费实例后点击部署。

部署完成后打开 Render 分配的网址即可使用在线编译器。

## 环境要求

- Docker 构建会使用 GCC 编译 `tinycpp`。
- 运行服务使用 Gunicorn 和 Flask。
- 用户源码限制为 64 KB，编译、链接和运行均限制为最多 5 秒。
- 当前直接在容器内编译并运行；生产环境请进一步使用容器级沙箱隔离。
