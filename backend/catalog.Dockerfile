# Runs the item catalog download and import. It is not part of the running site.
FROM python:3.11-slim@sha256:460ebf263e489b10d56154d7e3f4380623a3dbbb28c1c71d49a0a9766864801d
WORKDIR /app/data-pipeline
COPY data-pipeline/requirements.txt ./
RUN pip install --no-cache-dir --require-hashes -r requirements.txt \
    && mkdir -p /data /releases && chown 1000:1000 /data /releases && chmod 700 /data
COPY data-pipeline/*.py ./
ENV DB_PATH=/data/eso_catalog.db PYTHONDONTWRITEBYTECODE=1
USER 1000:1000
ENTRYPOINT ["python"]
