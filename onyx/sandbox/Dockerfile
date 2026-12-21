FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    MPLBACKEND=Agg

RUN apt-get update \
    && apt-get install -y --no-install-recommends bash \
    && rm -rf /var/lib/apt/lists/* \
    && pip install --no-cache-dir \
        pandas \
        numpy \
        matplotlib \
        openpyxl \
        pypdf \
        python-docx \
        reportlab \
    && useradd --create-home --uid 10001 --shell /usr/sbin/nologin sandbox

USER sandbox
WORKDIR /work

CMD ["python", "-c", "print('onyx-sandbox ready')"]
