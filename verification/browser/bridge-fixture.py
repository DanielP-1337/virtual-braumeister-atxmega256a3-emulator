"""Start an unmodified local Braumeister Bridge for the opt-in browser test."""

import asyncio
import importlib.util
import json
import sys
from pathlib import Path

from aiohttp.test_utils import TestServer


async def run(source):
    spec = importlib.util.spec_from_file_location("test_braumeister_bridge", source)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    bridge = module.Bridge({
        **module.DEFAULTS, "forward_to_cloud": False, "passthrough_url": "",
        "state_file": None, "control_enabled": True, "recipe_write_enabled": True,
    })
    device, api = module.build_apps(bridge)
    async with TestServer(device, host="127.0.0.1") as device_server, TestServer(api, host="127.0.0.1") as api_server:
        print(json.dumps({"device": str(device_server.make_url("/")), "api": str(api_server.make_url("/"))}), flush=True)
        await asyncio.to_thread(sys.stdin.readline)


if __name__ == "__main__":
    asyncio.run(run(Path(sys.argv[1])))
