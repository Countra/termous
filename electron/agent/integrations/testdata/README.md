此目录的证书和私钥是公开的测试夹具，仅用于回环 HTTPS 代理测试，不得用于部署或真实认证。

证书固定包含 `localhost`、`127.0.0.1` 和合成目标 `outside.fixture`，测试仅在隔离子进程通过 `NODE_EXTRA_CA_CERTS` 信任该证书，保留 TLS 校验。

需要更新到期证书时，在 web 仓库根目录使用本地 OpenSSL 生成并提交同一对文件：

```text
openssl req -config NUL -x509 -newkey rsa:2048 -sha256 -days 3650 -nodes -subj "/CN=localhost/O=Termous test fixture" -addext "subjectAltName=DNS:localhost,DNS:outside.fixture,IP:127.0.0.1" -keyout electron/agent/integrations/testdata/proxy-key.pem -out electron/agent/integrations/testdata/proxy-cert.pem
```

Linux/macOS 将 `-config NUL` 替换为 `-config /dev/null`。
