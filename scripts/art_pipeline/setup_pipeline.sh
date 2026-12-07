#!/usr/bin/env bash
set -euo pipefail

echo "=== S4WN Art Pipeline Setup ==="
if ! command -v blender >/dev/null 2>&1; then
  echo "Installing Blender 4.0 and Python imaging libraries..."
  sudo apt-get update -qq
  sudo apt-get install -y -qq blender python3-numpy python3-pil
fi

echo "Blender: $(blender --version | head -n 1)"
/usr/bin/python3 -c "import numpy, PIL; print('Python3 libs OK: numpy', numpy.__version__, 'PIL', PIL.__version__)"

if ! npx --no-install gltf-transform --version >/dev/null 2>&1; then
  echo "Installing @gltf-transform/cli and sharp for GLB WebP + quantization..."
  npm install --no-save @gltf-transform/cli @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions sharp
fi

echo "=== Art Pipeline Ready ==="
