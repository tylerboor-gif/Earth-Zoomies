#pragma once
// The quests. A new one is a new entry here: its wonder, what Hermes says, the signs of its lock in the order that opens it,
// the prize, and what the prize does to the flight. Text is plain ASCII. Places are metres east, south and up from the wonder's middle.
#include <vector>

#include "QuestVec.h"

namespace zquest {

enum class Shape { Sun, Moon, Star, Bolt };

struct Color {
  float r = 1, g = 1, b = 1;
};

/** A bowl of fire with a sign over it. */
struct Sign {
  Shape shape;
  Vec foot;           // where the bowl stands
  double size;        // height of the sign, in metres
  Color color;
  const char* lit;    // said when it is lit in its turn
  const char* hint;   // said when the player is stuck before it
};

/** How many times larger than bowlShape() its bowl is. */
inline double bowlOf(const Sign& sign) { return sign.size < 20 ? sign.size / 12 : 1.67; }

/** One number of ZoomiesFlight's tuning (Core/Tuning.h) by its name. */
struct Change {
  const char* number;
  double by;
};

struct Quest {
  const char* id;     // kept in the saved game: never change it
  const char* wonder; // Id in ZoomiesWonders' WonderList.h
  const char* title;
  const char* place;  // "Fly to ...", "needs ..."
  double lat, lon;
  double heading;     // degrees from north: where he looks as he falls towards it

  // What Hermes says. {laser}, {boost} and {quest} become the keys for these.
  std::vector<const char*> call;    // somewhere on Earth, out of nowhere. The last line is about the rings
  std::vector<const char*> again;   // the same for someone who has heard it all
  const char* over;                 // he lost the rings, and they came to him
  const char* later;                // he isn't interested
  std::vector<const char*> rings;   // one for each ring but the last
  const char* thrown;               // on the way
  std::vector<const char*> arrived;
  const char* through;              // he is at the gate and doesn't go in
  std::vector<const char*> inside;
  std::vector<const char*> back;    // the same when some signs burn already
  const char* note;                 // the riddle, on screen until it is solved
  std::vector<Sign> signs;          // in the order that opens the lock
  const char* early;                // wrong, and none was lit that could go out
  std::vector<const char*> wrong;   // and they all go out
  const char* held;                 // wrong, but by now they stay lit
  const char* open;
  Vec prize;
  std::vector<const char*> taken;
  std::vector<const char*> chase;   // while he flees
  const char* calm;                 // he didn't flee, and nothing happened
  std::vector<const char*> home;    // back on Earth

  const char* giftTitle;
  const char* gift;
  std::vector<Change> times;        // the flight's numbers are multiplied by these
  std::vector<Change> plus;         // and these are added
};

inline const std::vector<Quest>& allQuests() {
  static const std::vector<Quest> list = {
    {
      "FlameOfZeus", "Babylon", "The Flame of Zeus", "the Hanging Gardens",
      32.54255, 44.4210, 180,
      {
        "Psst. Flying person. Hermes here, god of thieves.",
        "Zeus keeps a spare flame in Babylon. Whoever has it flies a lot faster. He won't miss it.",
        "Follow my gold rings.",
      },
      { "Hermes again. Nobody has stolen that flame yet.", "Same gold rings." },
      "Over here! Gold, round, hard to miss.",
      "No? Fine. Press {quest} when you feel like stealing something.",
      {
        "You fly like a dropped sandwich. The flame will help with that.",
        "One more. The big one is a shortcut.",
      },
      "Hermes: Hold on to your pants!",
      { "Babylon! You're only 2,600 years late. Go in through the big ring." },
      "Right through the middle of the ring. If it's still dark in there, give it a moment.",
      {
        "There it is, on top of the garden. And he locked it. Of course he locked it.",
        "He left himself a note. Light the four signs in that order.",
        "Use your laser eyes ({laser}), or fly straight through a sign.",
      },
      { "You're back! And the signs you lit are still burning. Carry on." },
      "First the one who wakes you.\nThen the one who watches you sleep.\nThen the one you wish upon.\nLast, the one I throw.\n      Zeus",
      {
        { Shape::Sun, { 122, -312, 92 }, 28, { 1.0f, .45f, .03f }, "The sun! Rise and shine.", "Who wakes you every morning? Look on top of the great stepped tower." },
        { Shape::Moon, { -233, -168, 4.6 }, 22, { .22f, .48f, 1.0f }, "The moon. Halfway there.", "Pale, round, up all night. It's on the bridge over the river." },
        { Shape::Star, { 0, 67, 22 }, 13, { 1.0f, .10f, .38f }, "The star. What did you wish for?", "People wish upon it. It's on top of the blue gate." },
        { Shape::Bolt, { 136, 4, 14.4 }, 18, { .40f, .16f, 1.0f }, "The bolt! It's open!", "What does Zeus throw at people? It's on the palace roof, east of the garden." },
      },
      "Nope. There's an order to it. Read his note again.",
      {
        "Nope. They all went out. He's very proud of this lock.",
        "Wrong one. Somewhere up there, Zeus is giggling.",
        "Not that one. Read the note again. Slowly.",
      },
      "That's the wrong one, but I'm holding the others lit. You're welcome.",
      "Grab it. Quick, before he looks.",
      { 0, -71, 55 },
      { "You've got it! He looked! Press {boost} and GO!" },
      { "Zeus can't aim. Don't tell him.", "Missed again!", "That one was close. Don't look back." },
      "He's given up. Gods get bored so quickly. Take your time.",
      { "You stole from Zeus. In those pants. I'm so proud.", "I know a few more wonders. I'll be in touch." },
      "THUNDER START", "Press {boost} in the air and you're off like a bolt. You also build up speed faster and go faster.",
      { { "BoostTop", 1.5 }, { "BoostTopThin", 1.35 }, { "BoostDoubling", .7 } },
      { { "ThunderKick", 140 } },
    },
  };
  return list;
}

}  // namespace zquest
