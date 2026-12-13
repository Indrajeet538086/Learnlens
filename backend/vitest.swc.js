import { transformSync } from "@swc/core";

// The Nest classes use decorators (@Injectable, @Bind...) and the test runner
// cannot read them alone. This plugin compiles them like the build does.
export function decorators() {
  return {
    name: "decorators",
    enforce: "pre",
    transform(code, id) {
      if (!id.endsWith(".js") || id.includes("node_modules")) return null;
      if (!code.includes("@")) return null;

      const result = transformSync(code, {
        filename: id,
        swcrc: false,
        sourceMaps: true,
        jsc: {
          parser: {
            syntax: "ecmascript",
            decorators: true,
            decoratorsBeforeExport: true,
          },
          transform: { legacyDecorator: true },
          target: "es2023",
          keepClassNames: true,
        },
      });
      return { code: result.code, map: result.map };
    },
  };
}
