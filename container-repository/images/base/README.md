# Base runtime

Ubuntu 26.04, player UID/GID 1000 and a root entrypoint that prepares the session
runtime directory before dropping privileges. SSH is disabled by default and no
development key is included. For optional SSH, provide your own public key through
`SSH_PUBLIC_KEY` and explicitly set `ENABLE_SSH=1`.

From the repository root:

```sh
docker build -t kumori/base:dev container-repository/images/base
docker run --rm kumori/base:dev id
```
