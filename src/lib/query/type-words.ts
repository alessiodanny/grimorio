/**
 * Tutte le parole delle righe del tipo inglesi (tipi, supertipi, sottotipi), minuscole, dai dati
 * Oracle di Scryfall del 2026-10-26 (righe del tipo di carte e facce, divise su spazi, '—', '/').
 * Da rigenerare quando escono tipi nuovi: una parola mancante fa solo cercare anche i tipi stampati.
 */
const TYPE_WORDS = `
abian abyss adventure advisor aenar aetherborn ajani alara alfava alicorn alien ally aminatou
amonkhet amsterdam and andorian android androzani angel angrath antausia antelope apalapucia ape
arcane arcavios archer archon arkhos arlinn armadillo armored army art artifact artificer artist
arzakon ashiok assassin assembly-worker astartes asylum athlete atog attraction aura aurochs
autobot automaton avatar avishkar azgol azra background baddest, badger bahamut bajoran balloon
barbarian bard barnyard basic basilisk basri bat battle bear beast beaver beeble beholder
belenon berserker betazoid beyondia biggest, bird bison blind blood bloomburrow boar b.o.b.
bobblehead bolas bolas's book borg boss boxer brainiac bringer brushwagg bureaucrat byode
caitian calix camel capenna capybara card cardassian carrier cartouche case cat cave centaur
cephalid chameleon champion chandra chef chicago chicken child chimera chorus citizen clamfolk
clamhattan class cleric cloud clown clue cockatrice comet communicator conspiracy construct
contraption control cow coward coyote crab creature cridhe crocodile c'tan curse custodes
cyberman cyborg cyclops dack dakkon dalek daretti darillium dauthi davriel deb deer dellian
demigod demon denobulan desert designer detective devil dihada dinosaur djinn doctor dog
dominaria domri donkey dovin dragon drake dreadnought drix drone druid dryad duck dungeon
duskmourn dwarf dyfed earth eaturecray echidna echoir efreet egg el-aurian elder eldraine
eldrazi elemental elemental? elephant elf elite elk ellywick elminster elspeth elves emblem
employee enchantment equilor equipment ergamon ersta estrid eternal eternities etiquette event
ever excalbian eye fabacin faerie ferengi feroz ferret fiora fire fish flagbearer foldaria food
forest fortification foundations fox fractal freyalise frog fungus gallifrey gamer gamma
gargantikar gargoyle garruk gate germ giant gideon giraffe gith glimmer gnoll gnome goat
gobakhan goblin god gold golem gorgon gorn grandchild graveborn greensleeves gremlin griffin
grist guest guff gus hag halfling hamster harpy hatificer hawk head heartwood hedgehog hell
hellion hero hippo hippogriff hirogen homarid homunculus horror horse horsehead host huatli
human human? hydra hyena igpay ikoria illusion illyrian imp incarnation incubator infinity
inhuman inkling innistrad inquisitor insect instant inzerva iquatana ir island ixalan jace
jackal jaguar jared jaya jellyfish jeska judge juggernaut junction junk kaito kaldheim kamigawa
kandoka kangaroo karn karsus kasmina kavu kaya kelpien kephalai key killbot kindred kinshala
kiora kirin kithkin klingon knight knights koala kobold kolbahan kor koth kraken kree kwejian
kylem kyneth lady lair lamia lammasu land lander lanthanite las leech legend legendary lemur
lesson leviathan lhurgoyf library licid liliana lizard lobster locus lolth lord lorwyn lukka
luvion luxior magiccon mammoth manticore map mars master masticore meditation medusan mercadia
mercenary merfolk metathran metraxis mime mine minion minor minotaur minsc mirrodin missing
mission mite moag mole monger mongoose mongseng monk monkey monopoly moogle moon moonfolk
mordenkainen mount mountain mouse mummy muraganda mutagen mutant mutter's myr mystic naga nahiri
na'kuhl narset nastiest, nautilus nebula necron necros nephilim new nightmare nightstalker niko
ninja nissa nixilis noble noggle nomad nymph octopus of officer ogre oko omen omenpath ongoing
ooze or orc orgg orion otter ouphe outside ox oyster pangolin paratrooper peasant pegasus
penguin pentavite performer pest phelddagrif phenome-nom phenomenon phoenix phyrexia phyrexian
pilot pirate plains plan plane planeswalker planet plant platypus point poly pony porcupine
possum power-plant powerstone praetor primarch processor proper pyrulea q qu quest quintorius
rabbit rabiah raccoon ral ranger rat rath ravnica realm rebel reflection regatha reveler rhino
rigger robot rogue role room rowan rukh rune sable saga saheeli salamander samurai samut sand
saproling sarkhan satyr scarecrow scariest scheme scientist scion scorpion scout sculpture seal
secret see segovia serf serpent serra serra's servo shade shadowmoor shaman shandalar
shapeshifter shard shark sheep shenmeng shi'ar ship shrine siege sifa siren sivitri skaro
skeleton skrull skunk slith sliver sloth slug snail snake snow soldier soltari sorcerer sorcery
sorin spacecraft spawn specter spellshaper sphere sphinx spider spike spiral spirit splinter
sponge spuzzem spy squid squirrel starfish stickers stone summon surrakar survivor svega swamp
symbiote synth szat talosian tamiyo tarkir tasha teddy teferi tellarite tentacle teyo tezzeret
thalakos the theros tholian thomil thopter thrull thunder tibalt tiefling time token tosk tower
town townsfolk toy trap treasure tree treefolk trenzalore tribal tribble trill trilobite
triskelavite troll turtle tyranid tyvar ugin ulamog's ulgrotha undercity unicorn universewalker
universia unknown urza urzan urza's utrom valla vampire vampyre vanguard varmint vedalken vegas
vehicle vengeance venser vibranium villain vivien volver vorta vraska vronos vryn vulcan waiter
wall walrus wanderer warlock warrior weasel weird werewolf whale wildfire will windgrace wizard
wolf wolverine wombat world worm worzel wraith wrenn wrestler wurm xenagos xerex xindi yanggu
yanling yeti you you'll zariel zendikar zhalfir zombie zonian zubera
`;

/**
 * True se ogni parola del termine `t:` normalizzato è parte di una parola di tipo inglese: si sta
 * scrivendo in inglese e i tipi stampati non devono rispondere (in portoghese un Drake è
 * "Dragonete", in tedesco una vecchia Aura è "Verzaubere Land"), come su Scryfall. Le parole non
 * inglesi ("creatura", "elfo") cercano anche nei tipi stampati.
 */
export function isEnglishTypeTerm(term: string): boolean {
	const words = term.split(/[\s—/]+/).filter(Boolean);
	return words.length > 0 && words.every((w) => TYPE_WORDS.includes(w));
}
