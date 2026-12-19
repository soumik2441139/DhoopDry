# Lambda container patch review

The previously deployed digest `sha256:dc89a6e38c69210eeaeed60ce0867b3ac346b98cfbdec39b559afff01172d0d0` had 27 high findings across 11 installed OS packages. The candidate keeps the verified Lambda Python 3.12 amd64 base digest, upgrades through Amazon Linux release `2023.12.20261219`, and installs Expat from that release. Import and live weather smoke checks ran in the candidate image.

| Package group | High findings in old image | Installed version before | Available updated version installed in candidate |
|---|---:|---|---|
| glibc, common and both language packs | 8 | 2.34-231.amzn2023.0.6 | 2.34-231.amzn2023.0.8 |
| expat | 3 | 2.8.3-1.amzn2023.0.1 | 2.11.0-1.amzn2023.0.2 |
| gpgme | 1 | 1.23.2-182.amzn2023.0.1 | 1.23.2-183.amzn2023 |
| krb5-libs | 9 | 1.21.3-8.amzn2023.0.2 | 1.21.3-8.amzn2023.0.3 |
| libyaml | 1 | 0.2.5-5.amzn2023.0.2 | 0.2.5-5.amzn2023.0.3 |
| rpm and rpm-libs | 4 | 4.16.1.3-29.amzn2023.0.9 | 4.16.1.3-29.amzn2023.0.10 |
| sqlite-libs | 1 | 3.40.0-1.amzn2023.0.8 | 3.40.0-1.amzn2023.0.10 |

The API accepts JSON and uses a fixed HTTPS weather provider. The deployed profile store is DynamoDB. SQLite supports local profiles, and package installation occurs at image build time. The public API has no Kubernetes, Kerberos, archive upload, YAML or XML upload feature. glibc remains part of the native runtime and Expat supports the Rasterio dependency. These code-path observations help prioritize review. Native and transitive exposure still needs review, and ECR Basic scanning covers OS packages. [Amazon ECR scanning scope](https://docs.aws.amazon.com/AmazonECR/latest/userguide/image-scanning.html)

ECR returned `COMPLETE` with zero findings for candidate digest `sha256:093478a2edfd7036c9568b8258144688812b1a5a72cdbdc00d9a7d0f400cb663`. Lambda reported that digest as active in the preceding Mumbai staging release. This comparison covers the original 27 scanner findings. Application dependencies and transitive native packages still require independent release review.

The score correction reused the patched OS layers. ECR Basic returned `COMPLETE` and zero OS findings for the updated active digest `sha256:1d4ede00e7bde52d54681e7ccac39541e0051b4b67ffc3af180492828477714b` before the stack update.

The terrain preparation read the current Lambda digest and existing ECR scan again. It still returned `COMPLETE` with zero OS findings for that digest. PyPI returned no active advisories for the checked pins of Rasterio, pyproj, NumPy, pandas, boto3, FastAPI, Starlette, Pydantic, httpx, h11, requests and urllib3. That spot check does not cover native binaries shipped inside wheels or the rest of the lockfile. Rasterio 1.5.2 ships GDAL 3.12.2, and later GDAL bugfix releases exist. Prefer a compatible Rasterio wheel with verified native fixes when available. A separately installed GDAL package does not by itself replace the GDAL library loaded by Rasterio. Keep the tested dependency set until a replacement image passes GeoTIFF and scientific regressions. [Rasterio release and wheel contents](https://github.com/rasterio/rasterio/releases) · [GDAL releases](https://github.com/OSGeo/gdal/releases)
