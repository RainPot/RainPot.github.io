export type OceanSpecies =
  | "smallFish"
  | "tropicalFish"
  | "jellyfish"
  | "turtle"
  | "shark"
  | "whale"
  | "coral"
  | "seaweed"
  | "bubble";

export type OceanFacing = "left" | "right";

export type OceanSpriteDefinition = {
  id: string;
  species: OceanSpecies;
  facing: OceanFacing;
  frames: string[][];
};

const MIRROR_PAIRS: Record<string, string> = {
  "<": ">",
  ">": "<",
  "(": ")",
  ")": "(",
  "[": "]",
  "]": "[",
  "{": "}",
  "}": "{",
  "/": "\\",
  "\\": "/",
  "`": "'",
  "'": "`"
};

export function normalizeAsciiFrame(lines: readonly string[]): string[] {
  const width = lines.reduce((max, line) => Math.max(max, [...line].length), 0);
  return lines.map((line) => line.padEnd(width, " "));
}

export function mirrorAsciiFrame(lines: readonly string[]): string[] {
  return normalizeAsciiFrame(lines).map((line) =>
    [...line]
      .reverse()
      .map((char) => MIRROR_PAIRS[char] ?? char)
      .join("")
  );
}

const RAW_CATALOG: OceanSpriteDefinition[] = [
  // ── 小鱼群 ────────────────────────────────────────────────
  {
    id: "small-fish-dart",
    species: "smallFish",
    facing: "right",
    frames: [
      ["><(((o>"],
      [">-((o)>"],
      ["><(((o>"]
    ]
  },
  {
    id: "small-fish-minnow",
    species: "smallFish",
    facing: "right",
    frames: [
      ["><>"],
      [">-<>"]
    ]
  },
  {
    id: "small-fish-round",
    species: "smallFish",
    facing: "right",
    frames: [
      ["  ,-.", "\\( o )>", "  `-'"],
      ["  ,-.", "/( o )>", "  `-'"]
    ]
  },

  // ── 热带鱼 / 海鱼 ─────────────────────────────────────────
  {
    id: "tropical-angel",
    species: "tropicalFish",
    facing: "right",
    frames: [
      [
        "     /|",
        "    / |",
        " <\\/  o\\>",
        " /\\   _/",
        "    \\|"
      ],
      [
        "     /|",
        "    / |",
        " |/   o\\>",
        " |\\   _/",
        "    \\|"
      ]
    ]
  },
  {
    id: "tropical-puffer",
    species: "tropicalFish",
    facing: "right",
    frames: [
      [
        "   .-\"\"-.",
        " <{ .  o )>",
        "   `-..-' "
      ],
      [
        "   .-\"\"-.",
        " ={ .  o )>",
        "   `-..-' "
      ]
    ]
  },
  {
    id: "tropical-clown",
    species: "tropicalFish",
    facing: "right",
    frames: [
      [
        "   .---.",
        " ><| |o|>",
        "   `---'"
      ],
      [
        "   .---.",
        " >-| |o|>",
        "   `---'"
      ]
    ]
  },

  // ── 水母（伞盖脉冲 + 触手随波摇曳）──────────────────────
  {
    id: "jellyfish-moon",
    species: "jellyfish",
    facing: "right",
    frames: [
      [
        "   .-\"\"\"-.",
        "  /  o o  \\",
        "  \\  ---  /",
        "   `-----'",
        "   /| | |\\",
        "  / | | | \\",
        "    |   |"
      ],
      [
        "  .-\"\"\"\"\"-.",
        " /  o   o  \\",
        " \\   ---   /",
        "  `-------'",
        "   \\| | |/",
        "    | | |",
        "   /  |  \\"
      ],
      [
        "   .-\"\"\"-.",
        "  /  o o  \\",
        "  \\  ---  /",
        "   `-----'",
        "   || | ||",
        "    | | |",
        "    \\ | /"
      ]
    ]
  },
  {
    id: "jellyfish-mini",
    species: "jellyfish",
    facing: "right",
    frames: [
      [
        "  .-\"-.",
        " ( o o )",
        "  /| |\\",
        "   | |"
      ],
      [
        " .-\"\"\"-.",
        "( o   o )",
        "  \\| |/",
        "   | |"
      ]
    ]
  },

  // ── 海龟（前鳍划水）───────────────────────────────────────
  {
    id: "turtle-sea",
    species: "turtle",
    facing: "right",
    frames: [
      [
        "    .-----.   _",
        "  _/ # # # \\_/o\\",
        " / \\_______/ \\_/",
        " \\_/       \\_/"
      ],
      [
        "    .-----.   _",
        "  _/ # # # \\_/o\\",
        "   \\_______/  \\_",
        "   /       \\"
      ]
    ]
  },

  // ── 鲨鱼（流线型轮廓 + 摆尾）─────────────────────────────
  {
    id: "shark-reef",
    species: "shark",
    facing: "right",
    frames: [
      [
        "              /|",
        "        _____/ |______",
        "  |\\   /              \\_",
        "  | \\_/    ||    o      >",
        "  | / \\    ||    ______/",
        "  |/   \\________/",
        "          \\/"
      ],
      [
        "              /|",
        "        _____/ |______",
        " /|    /              \\_",
        " | \\__/    ||    o      >",
        " | /  \\    ||    ______/",
        " \\|    \\________/",
        "          \\/"
      ]
    ]
  },

  // ── 鲸鱼（大鲸轮廓 + 呼吸水雾 + 尾鳍摆动）─────────────────
  {
    id: "whale-blue",
    species: "whale",
    facing: "right",
    frames: [
      [
        "                         .  o  .",
        "                          \\ | /",
        "        .-------------'''''---.",
        " |\\    /                       `.",
        " | \\__/      _            o      `.",
        " | /  \\     / \\                    )",
        " |/    \\____\\_/___________________/",
        "              `-----------------'  "
      ],
      [
        "                         o  .  o",
        "                          \\ | /",
        "        .-------------'''''---.",
        "  |\\   /                       `.",
        "  | \\_/      _            o      `.",
        "  | / \\     / \\                    )",
        "  |/   \\____\\_/___________________/",
        "              `-----------------'  "
      ],
      [
        "                          .   .",
        "                           \\ /",
        "        .-------------'''''---.",
        " /|    /                       `.",
        " \\ \\__/      _            o      `.",
        " / /  \\     / \\                    )",
        " \\|    \\____\\_/___________________/",
        "              `-----------------'  "
      ]
    ]
  },

  // ── 珊瑚 ──────────────────────────────────────────────────
  {
    id: "coral-branch",
    species: "coral",
    facing: "right",
    frames: [
      [
        "  \\  |  /",
        "   \\ | /",
        "    \\|/",
        "     |",
        "    _|_"
      ]
    ]
  },
  {
    id: "coral-fan",
    species: "coral",
    facing: "right",
    frames: [
      [
        "  \\ | | /",
        "   \\| |/",
        "   \\ | /",
        "    \\|/",
        "     |"
      ]
    ]
  },
  {
    id: "coral-brain",
    species: "coral",
    facing: "right",
    frames: [
      [
        "   .-\"\"\"-.",
        "  / ~ ~ ~ \\",
        " | ~ ~~~ ~ |",
        "  \\_______/"
      ]
    ]
  },
  {
    id: "coral-tube",
    species: "coral",
    facing: "right",
    frames: [
      [
        "  _   _   _",
        " | | | | | |",
        " | | | | | |",
        "_|_|_|_|_|_|_"
      ]
    ]
  },

  // ── 海草（随水流左右轻摆）──────────────────────────────────
  {
    id: "seaweed-ribbon",
    species: "seaweed",
    facing: "right",
    frames: [
      ["  (", "   )", "  (", "   )", "  ("],
      ["   )", "  (", "   )", "  (", "   )"]
    ]
  },
  {
    id: "seaweed-tall",
    species: "seaweed",
    facing: "right",
    frames: [
      ["   )", "  (", "   )", "  (", "   )", "  (", "   )"],
      ["  (", "   )", "  (", "   )", "  (", "   )", "  ("]
    ]
  },

  // ── 气泡 ──────────────────────────────────────────────────
  {
    id: "bubble-o",
    species: "bubble",
    facing: "right",
    frames: [["o"]]
  },
  {
    id: "bubble-O",
    species: "bubble",
    facing: "right",
    frames: [["O"]]
  }
];

const OCEAN_CATALOG: OceanSpriteDefinition[] = RAW_CATALOG.map((sprite) => ({
  ...sprite,
  frames: sprite.frames.map(normalizeAsciiFrame)
}));

const SPRITE_MAP = new Map<string, OceanSpriteDefinition>(
  OCEAN_CATALOG.map((sprite) => [sprite.id, sprite])
);

export function getOceanSpriteCatalog(): OceanSpriteDefinition[] {
  return OCEAN_CATALOG;
}

export function getOceanSpriteById(id: string): OceanSpriteDefinition {
  const sprite = SPRITE_MAP.get(id);
  if (!sprite) {
    throw new Error(`未知海洋图鉴造型: ${id}`);
  }
  return sprite;
}
