# The locked environment for code and for the tests of Codex. Everything it needs is inside: it runs without a network.
FROM node:22-bookworm-slim AS node
RUN npm install -g typescript@5.9.3

FROM python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    MPLBACKEND=Agg

COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules

RUN apt-get update \
    && apt-get install -y --no-install-recommends bash libstdc++6 \
    && rm -rf /var/lib/apt/lists/* \
    && ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -s ../lib/node_modules/typescript/bin/tsc /usr/local/bin/tsc \
    && pip install --no-cache-dir \
        pandas \
        numpy \
        scipy \
        matplotlib \
        openpyxl \
        xlrd \
        pypdf \
        python-docx \
        reportlab \
        pytest \
    && useradd --create-home --uid 10001 --shell /usr/sbin/nologin sandbox \
    && python -c "import pandas, scipy, openpyxl, pytest" && node --version && npm --version && tsc --version

USER sandbox
WORKDIR /work

CMD ["python", "-c", "print('onyx-sandbox ready')"]
