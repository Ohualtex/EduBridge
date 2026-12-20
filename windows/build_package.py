"""Assemble the offline Windows x64 folder from verified local inputs."""

import argparse
import hashlib
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
from zipfile import ZipFile


WINDOWS_DIR = Path(__file__).resolve().parent
REPO = WINDOWS_DIR.parent
NODE = "node-v22.24.0-win-x64"
LLAMA = "llama-b13504-bin-win-cpu-x64.zip"
MODEL = "2b-v4-step200-Q4_K_M.gguf"
VC_REDIST = "vc_redist.x64.exe"
INPUTS = {
    f"{NODE}.zip": "4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366",
    LLAMA: "f8647c89d4667cfcde779ac2b748cf200972604cb6e3ecda672c04af958f2226",
    MODEL: "8eb7c0d8951e83c940d01b8abaacd11152d9889fb20ed4a96fd1f15661b9d3e7",
    VC_REDIST: "7aca0477c32519e54d888102ecf02495c8c05f83d61858a73bf75958ddc29835",
}
LLAMA_SERVER_FILES = {
    "llama-server.exe", "llama-server-impl.dll", "llama-common.dll",
    "llama.dll", "mtmd.dll", "libomp.dll",
}
VC_DLLS = ("msvcp140.dll", "vcruntime140.dll", "vcruntime140_1.dll")


def checksum(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def extract_zip_member(archive, name, destination):
    with archive.open(name) as source, destination.open("wb") as target:
        shutil.copyfileobj(source, target)


def extract_cab_member(tar, cabinet, name, destination):
    with destination.open("wb") as stream:
        subprocess.run([tar, "-xOf", str(cabinet), name], stdout=stream, check=True)


def install_vc_runtime(tar, installer, scratch, destination):
    # The pinned Microsoft bundle contains the x64 Minimum Runtime cabinet as a4.
    payload = installer.read_bytes()
    offset = 629944
    if payload[offset:offset + 4] != b"MSCF":
        raise ValueError("The expected Microsoft cabinet was not found.")
    length = struct.unpack_from("<I", payload, offset + 8)[0]
    bundle = scratch / "redist.cab"
    bundle.write_bytes(payload[offset:offset + length])
    runtime = scratch / "x64-minimum.cab"
    extract_cab_member(tar, bundle, "a4", runtime)
    for name in VC_DLLS:
        extract_cab_member(tar, runtime, f"{name}_amd64", destination / name)


def build(assets, output, tar):
    if output.exists():
        raise ValueError(f"Output already exists: {output}")
    for name, expected in INPUTS.items():
        if checksum(assets / name) != expected:
            raise ValueError(f"SHA-256 does not match the pinned input: {name}")

    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".edubridge-windows-", dir=output.parent) as work:
        scratch = Path(work)
        folder = scratch / output.name
        node_dir = folder / "runtime" / "node"
        llama_dir = folder / "runtime" / "llama"
        models = folder / "models"
        for path in (node_dir, llama_dir, models):
            path.mkdir(parents=True)
        licenses = folder / "licenses"
        shutil.copytree(WINDOWS_DIR / "licenses", licenses)

        with ZipFile(assets / f"{NODE}.zip") as archive:
            extract_zip_member(archive, f"{NODE}/node.exe", node_dir / "node.exe")
            extract_zip_member(archive, f"{NODE}/LICENSE", licenses / "Node.js.txt")
        with ZipFile(assets / LLAMA) as archive:
            required = LLAMA_SERVER_FILES | {"ggml.dll", "ggml-base.dll", "ggml-rpc.dll", "ggml-cpu-x64.dll"}
            backends = {
                name for name in archive.namelist()
                if name.startswith("ggml-cpu-") and name.endswith(".dll")
            }
            for name in sorted(required | backends):
                extract_zip_member(archive, name, llama_dir / name)
            extract_zip_member(archive, "LICENSE-LLVM-OpenMP", licenses / "LLVM-OpenMP.txt")
        install_vc_runtime(tar, assets / VC_REDIST, scratch, llama_dir)

        shutil.copyfile(assets / MODEL, models / MODEL)
        shutil.copytree(REPO / "lessons", folder / "lessons")
        shutil.copytree(
            REPO / "desktop", folder / "desktop",
            ignore=shutil.ignore_patterns("*.test.mjs"),
        )
        for name in ("launch.mjs", "KULLANIM.txt"):
            shutil.copyfile(WINDOWS_DIR / name, folder / name)
        (folder / "EduBridge.cmd").write_bytes(
            (WINDOWS_DIR / "EduBridge.cmd").read_text(encoding="ascii").replace("\n", "\r\n").encode("ascii")
        )

        manifest = []
        for path in sorted(folder.rglob("*")):
            if path.is_file():
                digest = checksum(path)
                if path == models / MODEL and digest != INPUTS[MODEL]:
                    raise ValueError("The packaged model did not match the verified input.")
                manifest.append(f"{digest}  {path.relative_to(folder).as_posix()}\n")
        (folder / "SHA256SUMS.txt").write_text("".join(manifest), encoding="utf-8")
        folder.rename(output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("assets", type=Path, help="Directory containing the four pinned input files")
    parser.add_argument("--output", type=Path, default=REPO / "dist" / "EduBridge-Windows-x64")
    args = parser.parse_args()
    tar = shutil.which("bsdtar") or shutil.which("tar.exe")
    if tar is None:
        parser.error("Package preparation requires bsdtar or Windows tar.exe to read Microsoft cabinets.")
    output = args.output.resolve()
    try:
        build(args.assets.resolve(), output, tar)
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Package preparation failed: {error}\n")
    print(f"Windows USB package created at {output}")


if __name__ == "__main__":
    main()
