# 参与开发

## 本地要求

- Node.js 20.19+（不含 21.x）或 22.12+
- npm（使用提交的 `package-lock.json`）

```sh
npm ci
npm test
npm run build
```

提交前请确保测试和构建通过，不提交 `.env`、密钥、本地草稿、`node_modules`、构建结果或浏览器测试输出。`src/vendor` 与 `src/doocs` 的内容须保留各自许可文件和来源声明；新增或修改第三方代码前先核对对应许可证。
