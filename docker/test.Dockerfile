FROM limecode-dev

# Headless GUI test harness: virtual display + WM + input + capture.
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
    xvfb x11-apps openbox imagemagick xdotool dbus-x11 fonts-dejavu-core \
    tesseract-ocr \
    && rm -rf /var/lib/apt/lists/*
