export interface Opening {
  eco: string;
  name: string;
}

/**
 * Normalized SAN sequence (space-separated) to ECO code and opening name.
 * Sorted conceptually from shorter foundation moves to deeper variations.
 */
export const OPENINGS_BY_MOVES: Record<string, Opening> = {
  // --- Flank & Rare Openings ---
  'a3': { eco: 'A00', name: "Anderssen's Opening" },
  'b3': { eco: 'A01', name: 'Nimzo-Larsen Attack' },
  'b4': { eco: 'A00', name: 'Polish Opening (Sokolsky)' },
  'c3': { eco: 'A00', name: 'Saragossa Opening' },
  'Nc3': { eco: 'A00', name: 'Van Geet Opening (Dunst)' },
  'f4': { eco: 'A02', name: "Bird's Opening" },
  'f4 d5': { eco: 'A03', name: "Bird's Opening: Dutch Variation" },
  'g3': { eco: 'A00', name: "King's Fianchetto Opening (Benko)" },
  'g4': { eco: 'A00', name: 'Grob Opening' },
  'Nh3': { eco: 'A00', name: 'Amar Opening' },
  'Na3': { eco: 'A00', name: 'Durkin Opening' },

  // --- Réti & English ---
  'Nf3': { eco: 'A04', name: 'Réti Opening' },
  'Nf3 d5': { eco: 'A06', name: 'Réti Opening' },
  'Nf3 d5 g3': { eco: 'A07', name: "King's Indian Attack" },
  'Nf3 d5 c4': { eco: 'A09', name: 'Réti Opening: Advance' },
  'Nf3 Nf6': { eco: 'A05', name: 'Réti: King\'s Knight' },
  'c4': { eco: 'A10', name: 'English Opening' },
  'c4 e5': { eco: 'A20', name: 'English Opening: King\'s English' },
  'c4 e5 Nc3': { eco: 'A21', name: 'English Opening: King\'s English' },
  'c4 e5 Nc3 Nf6': { eco: 'A22', name: 'English Opening: Two Knights' },
  'c4 e5 Nc3 Nf6 Nf3 Nc6': { eco: 'A28', name: 'English Opening: Four Knights' },
  'c4 e5 Nc3 Nc6': { eco: 'A25', name: 'English Opening: Closed' },
  'c4 c5': { eco: 'A30', name: 'English Opening: Symmetrical' },
  'c4 c5 Nf3 Nf6': { eco: 'A34', name: 'English Opening: Symmetrical' },
  'c4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7 Nf3 Nf6': { eco: 'A36', name: 'English Opening: Symmetrical Four Knights' },
  'c4 Nf6': { eco: 'A15', name: 'English Opening: Anglo-Indian Defense' },
  'c4 e6': { eco: 'A13', name: 'English Opening: Agincourt Defense' },
  'c4 c6': { eco: 'A11', name: 'English Opening: Caro-Kann Defensive System' },

  // --- 1. d4 without 2. c4 (d4 Specialties) ---
  'd4': { eco: 'A40', name: "Queen's Pawn Game" },
  'd4 d5': { eco: 'D00', name: "Queen's Pawn Game" },
  'd4 d5 Nf3': { eco: 'D02', name: "Queen's Pawn Game" },
  'd4 d5 Nf3 Nf6 Bf4': { eco: 'D02', name: 'London System' },
  'd4 Nf6 Nf3 d5 Bf4': { eco: 'D02', name: 'London System' },
  'd4 d5 Bf4': { eco: 'D00', name: 'London System' },
  'd4 d5 Bf4 Nf6 e3': { eco: 'D02', name: 'London System' },
  'd4 d5 Nc3 Nf6 Bf4': { eco: 'D00', name: 'Jobava London System' },
  'd4 Nf6 Bf4': { eco: 'A45', name: 'London System' },
  'd4 d5 e3': { eco: 'D00', name: 'Colle System' },
  'd4 d5 Nf3 Nf6 e3': { eco: 'D05', name: 'Colle System' },
  'd4 d5 Bg5': { eco: 'D00', name: 'Levitsky Attack' },
  'd4 Nf6 Bg5': { eco: 'A45', name: 'Trompowsky Attack' },
  'd4 Nf6 Nf3 e6 Bg5': { eco: 'A46', name: 'Torre Attack' },
  'd4 f5': { eco: 'A80', name: 'Dutch Defense' },
  'd4 f5 g3': { eco: 'A81', name: 'Dutch Defense: Leningrad' },
  'd4 f5 c4 Nf6 g3 e6 Bg2 Be7': { eco: 'A85', name: 'Dutch Defense: Classical' },
  'd4 f5 e4': { eco: 'A82', name: 'Dutch Defense: Staunton Gambit' },

  // --- Queen's Gambit & Slav ---
  'd4 d5 c4': { eco: 'D06', name: "Queen's Gambit" },
  'd4 d5 c4 dxc4': { eco: 'D20', name: "Queen's Gambit Accepted" },
  'd4 d5 c4 dxc4 Nf3 Nf6 e3': { eco: 'D22', name: "Queen's Gambit Accepted: Classical" },
  'd4 d5 c4 e6': { eco: 'D30', name: "Queen's Gambit Declined" },
  'd4 d5 c4 e6 Nc3 Nf6': { eco: 'D35', name: "Queen's Gambit Declined: Three Knights" },
  'd4 d5 c4 e6 Nc3 Nf6 cxd5 exd5': { eco: 'D35', name: "Queen's Gambit Declined: Exchange" },
  'd4 d5 c4 e6 Nc3 Nf6 Bg5': { eco: 'D50', name: "Queen's Gambit Declined: Modern Variation" },
  'd4 d5 c4 e6 Nc3 Nf6 Nf3 Be7': { eco: 'D53', name: "Queen's Gambit Declined: Orthodox" },
  'd4 d5 c4 e6 Nc3 c5': { eco: 'D32', name: 'Tarrasch Defense' },
  'd4 d5 c4 c6': { eco: 'D10', name: 'Slav Defense' },
  'd4 d5 c4 c6 Nf3 Nf6': { eco: 'D11', name: 'Slav Defense' },
  'd4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4': { eco: 'D15', name: 'Slav Defense: Accepted' },
  'd4 d5 c4 c6 Nf3 Nf6 Nc3 e6': { eco: 'D43', name: 'Semi-Slav Defense' },
  'd4 d5 c4 c6 Nf3 Nf6 Nc3 e6 e3': { eco: 'D45', name: 'Semi-Slav: Meran Variation' },
  'd4 d5 c4 Nc6': { eco: 'D07', name: 'Chigorin Defense' },
  'd4 d5 c4 Bf5': { eco: 'D06', name: 'Baltic Defense' },
  'd4 d5 c4 e5': { eco: 'D08', name: 'Albin Counter-Gambit' },

  // --- Indian Defenses ---
  'd4 Nf6': { eco: 'A45', name: 'Indian Defense' },
  'd4 Nf6 c4': { eco: 'E00', name: 'Indian Defense' },
  'd4 Nf6 c4 e6': { eco: 'E00', name: 'East Indian Defense' },
  'd4 Nf6 c4 e6 g3': { eco: 'E01', name: 'Catalan Opening' },
  'd4 Nf6 c4 e6 g3 d5 Bg2': { eco: 'E06', name: 'Catalan Opening: Closed' },
  'd4 Nf6 c4 e6 g3 d5 Bg2 Be7 Nf3 O-O O-O': { eco: 'E06', name: 'Catalan Opening: Closed Main Line' },
  'd4 Nf6 c4 e6 Nc3 Bb4': { eco: 'E20', name: 'Nimzo-Indian Defense' },
  'd4 Nf6 c4 e6 Nc3 Bb4 e3': { eco: 'E40', name: 'Nimzo-Indian: Rubinstein' },
  'd4 Nf6 c4 e6 Nc3 Bb4 Qc2': { eco: 'E32', name: 'Nimzo-Indian: Classical' },
  'd4 Nf6 c4 e6 Nf3 b6': { eco: 'E12', name: "Queen's Indian Defense" },
  'd4 Nf6 c4 e6 Nf3 Bb4+': { eco: 'E11', name: 'Bogo-Indian Defense' },
  'd4 Nf6 c4 g6': { eco: 'E60', name: "King's Indian / Grünfeld" },
  'd4 Nf6 c4 g6 Nc3 Bg7': { eco: 'E60', name: "King's Indian Defense" },
  'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6': { eco: 'E70', name: "King's Indian Defense" },
  'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O': { eco: 'E91', name: "King's Indian Defense: Classical" },
  'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5': { eco: 'E92', name: "King's Indian: Classical Main Line" },
  'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3': { eco: 'E80', name: "King's Indian: Sämisch Variation" },
  'd4 Nf6 c4 g6 Nc3 Bg7 Nf3 d6 g3 O-O Bg2': { eco: 'E62', name: "King's Indian: Fianchetto" },
  'd4 Nf6 c4 g6 Nc3 d5': { eco: 'D80', name: 'Grünfeld Defense' },
  'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7': { eco: 'D85', name: 'Grünfeld Defense: Exchange' },
  'd4 Nf6 c4 c5': { eco: 'A56', name: 'Benoni Defense' },
  'd4 Nf6 c4 c5 d5': { eco: 'A56', name: 'Benoni Defense' },
  'd4 Nf6 c4 c5 d5 e6 Nc3 exd5 cxd5 d6': { eco: 'A60', name: 'Modern Benoni' },
  'd4 Nf6 c4 c5 d5 b5': { eco: 'A57', name: 'Benko Gambit' },
  'd4 Nf6 c4 e5': { eco: 'A51', name: 'Budapest Gambit' },

  // --- 1. e4 Open Games (1. e4 e5) ---
  'e4': { eco: 'B00', name: "King's Pawn Game" },
  'e4 e5': { eco: 'C20', name: 'Open Game' },
  'e4 e5 Nf3': { eco: 'C40', name: "King's Knight Opening" },
  'e4 e5 Nf3 Nc6': { eco: 'C44', name: "King's Knight: Normal" },
  'e4 e5 Nf3 Nc6 Bc4': { eco: 'C50', name: 'Italian Game' },
  'e4 e5 Nf3 Nc6 Bc4 Bc5': { eco: 'C50', name: 'Giuoco Piano' },
  'e4 e5 Nf3 Nc6 Bc4 Bc5 d3': { eco: 'C50', name: 'Giuoco Pianissimo' },
  'e4 e5 Nf3 Nc6 Bc4 Bc5 c3': { eco: 'C53', name: 'Giuoco Piano: Main Line' },
  'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4': { eco: 'C54', name: 'Giuoco Piano: Classical' },
  'e4 e5 Nf3 Nc6 Bc4 Bc5 b4': { eco: 'C51', name: 'Evans Gambit' },
  'e4 e5 Nf3 Nc6 Bc4 Nf6': { eco: 'C55', name: 'Two Knights Defense' },
  'e4 e5 Nf3 Nc6 Bc4 Nf6 d3': { eco: 'C55', name: 'Two Knights Defense: Modern' },
  'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5': { eco: 'C57', name: 'Two Knights: Fried Liver Attack' },
  'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5': { eco: 'C58', name: 'Two Knights: Polerio Defense' },
  'e4 e5 Nf3 Nc6 Bc4 Be7': { eco: 'C50', name: 'Hungarian Defense' },
  'e4 e5 Nf3 Nc6 Bb5': { eco: 'C60', name: 'Ruy Lopez (Spanish Opening)' },
  'e4 e5 Nf3 Nc6 Bb5 a6': { eco: 'C70', name: 'Ruy Lopez: Morphy Defense' },
  'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6': { eco: 'C80', name: 'Ruy Lopez: Closed' },
  'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Nxe4': { eco: 'C80', name: 'Ruy Lopez: Open Defense' },
  'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7': { eco: 'C84', name: 'Ruy Lopez: Closed' },
  'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 O-O c3 d5': { eco: 'C89', name: 'Ruy Lopez: Marshall Attack' },
  'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O': { eco: 'C92', name: 'Ruy Lopez: Chigorin / Breyer' },
  'e4 e5 Nf3 Nc6 Bb5 a6 Bxc6': { eco: 'C68', name: 'Ruy Lopez: Exchange Variation' },
  'e4 e5 Nf3 Nc6 Bb5 Nf6': { eco: 'C65', name: 'Ruy Lopez: Berlin Defense' },
  'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4': { eco: 'C67', name: 'Ruy Lopez: Berlin, Rio Gambit' },
  'e4 e5 Nf3 Nc6 Bb5 f5': { eco: 'C63', name: 'Ruy Lopez: Schliemann Defense' },
  'e4 e5 Nf3 Nc6 d4': { eco: 'C45', name: 'Scotch Game' },
  'e4 e5 Nf3 Nc6 d4 exd4 Nxd4': { eco: 'C45', name: 'Scotch Game' },
  'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5': { eco: 'C45', name: 'Scotch Game: Classical' },
  'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6': { eco: 'C45', name: 'Scotch Game: Mieses' },
  'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nc3 Bb4': { eco: 'C45', name: 'Scotch Four Knights' },
  'e4 e5 Nf3 Nc6 Nc3': { eco: 'C46', name: 'Three Knights Opening' },
  'e4 e5 Nf3 Nc6 Nc3 Nf6': { eco: 'C47', name: 'Four Knights Game' },
  'e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5': { eco: 'C48', name: 'Four Knights Game: Spanish' },
  'e4 e5 Nf3 Nf6': { eco: 'C42', name: "Petrov's Defense (Russian Game)" },
  'e4 e5 Nf3 Nf6 Nxe5': { eco: 'C42', name: "Petrov's Defense: Classical" },
  'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4': { eco: 'C42', name: "Petrov's Defense: Classical Attack" },
  'e4 e5 Nf3 d6': { eco: 'C41', name: 'Philidor Defense' },
  'e4 e5 f4': { eco: 'C30', name: "King's Gambit" },
  'e4 e5 f4 exf4': { eco: 'C33', name: "King's Gambit Accepted" },
  'e4 e5 f4 d5': { eco: 'C31', name: "King's Gambit: Falkbeer Counter-Gambit" },
  'e4 e5 Nc3': { eco: 'C25', name: 'Vienna Game' },
  'e4 e5 Nc3 Nf6': { eco: 'C26', name: 'Vienna Game' },
  'e4 e5 Nc3 Nf6 f4': { eco: 'C29', name: 'Vienna Gambit' },
  'e4 e5 Bc4': { eco: 'C23', name: "Bishop's Opening" },
  'e4 e5 d4': { eco: 'C21', name: 'Center Game' },
  'e4 e5 d4 exd4 c3': { eco: 'C21', name: 'Danish Gambit' },

  // --- Sicilian Defense (1. e4 c5) ---
  'e4 c5': { eco: 'B20', name: 'Sicilian Defense' },
  'e4 c5 Nf3': { eco: 'B27', name: 'Sicilian Defense' },
  'e4 c5 Nf3 d6': { eco: 'B50', name: 'Sicilian Defense' },
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3': { eco: 'B54', name: 'Sicilian Defense: Open' },
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6': { eco: 'B90', name: 'Sicilian Defense: Najdorf Variation' },
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5': { eco: 'B94', name: 'Sicilian: Najdorf, Classical' },
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2': { eco: 'B92', name: 'Sicilian: Najdorf, Opocensky' },
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3': { eco: 'B90', name: 'Sicilian: Najdorf, English Attack' },
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5': { eco: 'B90', name: 'Sicilian: Najdorf, English Attack' },
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6': { eco: 'B70', name: 'Sicilian Defense: Dragon Variation' },
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3': { eco: 'B75', name: 'Sicilian: Dragon, Yugoslav Attack' },
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6': { eco: 'B80', name: 'Sicilian Defense: Scheveningen' },
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6': { eco: 'B60', name: 'Sicilian Defense: Classical' },
  'e4 c5 Nf3 d6 Bb5+': { eco: 'B51', name: 'Sicilian Defense: Moscow Variation' },
  'e4 c5 Nf3 Nc6': { eco: 'B30', name: 'Sicilian Defense: Old Sicilian' },
  'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4': { eco: 'B32', name: 'Sicilian Defense: Open' },
  'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5': { eco: 'B33', name: 'Sicilian Defense: Sveshnikov' },
  'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6': { eco: 'B34', name: 'Sicilian: Accelerated Dragon' },
  'e4 c5 Nf3 Nc6 Bb5': { eco: 'B30', name: 'Sicilian Defense: Rossolimo Variation' },
  'e4 c5 Nf3 e6': { eco: 'B40', name: 'Sicilian Defense: French Variation' },
  'e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6': { eco: 'B41', name: 'Sicilian Defense: Kan (Paulsen)' },
  'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6': { eco: 'B44', name: 'Sicilian Defense: Taimanov Variation' },
  'e4 c5 c3': { eco: 'B22', name: 'Sicilian Defense: Alapin Variation' },
  'e4 c5 c3 d5': { eco: 'B22', name: 'Sicilian: Alapin, Main Line' },
  'e4 c5 c3 Nf6': { eco: 'B22', name: 'Sicilian: Alapin, Nf6' },
  'e4 c5 Nc3': { eco: 'B23', name: 'Sicilian Defense: Closed' },
  'e4 c5 d4': { eco: 'B21', name: 'Sicilian Defense: Smith-Morra Gambit' },

  // --- French Defense (1. e4 e6) ---
  'e4 e6': { eco: 'C00', name: 'French Defense' },
  'e4 e6 d4 d5': { eco: 'C00', name: 'French Defense' },
  'e4 e6 d4 d5 e5': { eco: 'C02', name: 'French Defense: Advance Variation' },
  'e4 e6 d4 d5 e5 c5': { eco: 'C02', name: 'French Defense: Advance, Main Line' },
  'e4 e6 d4 d5 exd5': { eco: 'C01', name: 'French Defense: Exchange Variation' },
  'e4 e6 d4 d5 Nc3': { eco: 'C10', name: 'French Defense: Paulsen' },
  'e4 e6 d4 d5 Nc3 Bb4': { eco: 'C15', name: 'French Defense: Winawer Variation' },
  'e4 e6 d4 d5 Nc3 Bb4 e5': { eco: 'C17', name: 'French Defense: Winawer, Advance' },
  'e4 e6 d4 d5 Nc3 Nf6': { eco: 'C11', name: 'French Defense: Classical' },
  'e4 e6 d4 d5 Nd2': { eco: 'C03', name: 'French Defense: Tarrasch Variation' },
  'e4 e6 d4 d5 Nd2 Nf6': { eco: 'C05', name: 'French: Tarrasch, Closed' },
  'e4 e6 d4 d5 Nd2 c5': { eco: 'C07', name: 'French: Tarrasch, Open' },

  // --- Caro-Kann Defense (1. e4 c6) ---
  'e4 c6': { eco: 'B10', name: 'Caro-Kann Defense' },
  'e4 c6 d4 d5': { eco: 'B12', name: 'Caro-Kann Defense' },
  'e4 c6 d4 d5 e5': { eco: 'B12', name: 'Caro-Kann Defense: Advance Variation' },
  'e4 c6 d4 d5 e5 Bf5': { eco: 'B12', name: 'Caro-Kann: Advance, Main Line' },
  'e4 c6 d4 d5 e5 c5': { eco: 'B12', name: 'Caro-Kann: Advance, Botvinnik-Carls' },
  'e4 c6 d4 d5 exd5 cxd5': { eco: 'B13', name: 'Caro-Kann Defense: Exchange Variation' },
  'e4 c6 d4 d5 exd5 cxd5 c4': { eco: 'B13', name: 'Caro-Kann Defense: Panov-Botvinnik Attack' },
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4': { eco: 'B18', name: 'Caro-Kann Defense: Classical' },
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5': { eco: 'B18', name: 'Caro-Kann Defense: Classical' },
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7': { eco: 'B17', name: 'Caro-Kann Defense: Steinitz (Karpov)' },
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Nxf6+ gxf6': { eco: 'B16', name: 'Caro-Kann Defense: Bronstein-Larsen' },

  // --- Other 1. e4 Responses ---
  'e4 d5': { eco: 'B01', name: 'Scandinavian Defense' },
  'e4 d5 exd5 Qxd5': { eco: 'B01', name: 'Scandinavian Defense: Mieses-Kotroc' },
  'e4 d5 exd5 Nf6': { eco: 'B01', name: 'Scandinavian Defense: Modern' },
  'e4 Nf6': { eco: 'B02', name: "Alekhine's Defense" },
  'e4 Nf6 e5 Nd5': { eco: 'B02', name: "Alekhine's Defense" },
  'e4 Nf6 e5 Nd5 d4 d6 Nf3': { eco: 'B04', name: "Alekhine's Defense: Modern" },
  'e4 g6': { eco: 'B06', name: 'Modern Defense' },
  'e4 d6': { eco: 'B07', name: 'Pirc Defense' },
  'e4 d6 d4 Nf6 Nc3 g6': { eco: 'B08', name: 'Pirc Defense: Classical' },
  'e4 c5 f4': { eco: 'B21', name: 'Sicilian: Grand Prix Attack' },
};

/**
 * Common FENs (board placement only) mapped to Opening for instant FEN/position lookups.
 */
export const OPENINGS_BY_FEN_KEY: Record<string, Opening> = {
  'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR': { eco: 'B00', name: "King's Pawn Game" },
  'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR': { eco: 'C20', name: 'Open Game' },
  'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R': { eco: 'C44', name: "King's Knight" },
  'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R': { eco: 'C50', name: 'Giuoco Piano' },
  'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R': { eco: 'C55', name: 'Two Knights Defense' },
  'r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R': { eco: 'C70', name: 'Ruy Lopez: Morphy Defense' },
  'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR': { eco: 'B20', name: 'Sicilian Defense' },
  'rnbqkb1r/pp2pppp/3p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R': { eco: 'B54', name: 'Sicilian Defense: Open' },
  'rnbqkb1r/1p2pppp/p2p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R': { eco: 'B90', name: 'Sicilian Defense: Najdorf Variation' },
  'rnbqkbnr/pppp1ppp/4p3/8/4P3/8/PPPP1PPP/RNBQKBNR': { eco: 'C00', name: 'French Defense' },
  'rnbqkbnr/pp1ppppp/2p5/8/4P3/8/PPPP1PPP/RNBQKBNR': { eco: 'B10', name: 'Caro-Kann Defense' },
  'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR': { eco: 'B01', name: 'Scandinavian Defense' },
  'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR': { eco: 'A40', name: "Queen's Pawn Game" },
  'rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR': { eco: 'D06', name: "Queen's Gambit" },
  'rnbqkbnr/ppp2ppp/4p3/3p4/2PP4/8/PP2PPPP/RNBQKBNR': { eco: 'D30', name: "Queen's Gambit Declined" },
  'rnbqkbnr/pp2pppp/2p5/3p4/2PP4/8/PP2PPPP/RNBQKBNR': { eco: 'D10', name: 'Slav Defense' },
  'rnbqkb1r/pppppppp/5n2/8/2PP4/8/PP2PPPP/RNBQKBNR': { eco: 'E00', name: 'Indian Defense' },
  'rnbqkb1r/pppppp1p/5np1/8/2PP4/8/PP2PPPP/RNBQKBNR': { eco: 'E60', name: "King's Indian / Grünfeld" },
  'rnbqk2r/ppppppbp/5np1/8/2PP4/2N5/PP2PPPP/R1BQKBNR': { eco: 'E60', name: "King's Indian Defense" },
  'rnbqkb1r/pp1ppppp/5n2/2p5/2PP4/8/PP2PPPP/RNBQKBNR': { eco: 'A56', name: 'Benoni Defense' },
  'rnbqkbnr/pppppppp/8/8/2P5/8/PP1PPPPP/RNBQKBNR': { eco: 'A10', name: 'English Opening' },
  'rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R': { eco: 'A04', name: 'Réti Opening' },
};

/**
 * Identifies the chess opening given a list of played SAN moves and optionally the current FEN.
 * Matches against move sequences from longest to shortest prefix, falling back to FEN matching.
 */
export function identifyOpening(sanMoves: string[], fen?: string): Opening | null {
  let moveMatch: Opening | null = null;
  let matchedLen = 0;

  if (sanMoves.length > 0) {
    // Try matching prefixes from full length down to 1 move
    for (let i = sanMoves.length; i >= 1; i--) {
      const key = sanMoves.slice(0, i).join(' ');
      const match = OPENINGS_BY_MOVES[key];
      if (match) {
        moveMatch = match;
        matchedLen = i;
        break;
      }
    }
  }

  // Prefer exact FEN match when no move sequence matched or only a shallow opening move matched (transposition)
  if (fen && (!moveMatch || matchedLen <= 2)) {
    const boardKey = fen.split(' ')[0];
    const fenMatch = OPENINGS_BY_FEN_KEY[boardKey];
    if (fenMatch) {
      return fenMatch;
    }
  }

  return moveMatch;
}

export interface OpeningContinuation {
  san: string;
  eco: string;
  name: string;
}

interface BookIndex {
  prefixes: Set<string>;
  continuations: Map<string, OpeningContinuation[]>;
}

let cachedBookIndex: BookIndex | null = null;

function getBookIndex(): BookIndex {
  if (cachedBookIndex) return cachedBookIndex;

  const prefixes = new Set<string>();
  const childMap = new Map<string, Map<string, { opening: Opening; depth: number }>>();

  for (const [key, opening] of Object.entries(OPENINGS_BY_MOVES)) {
    const tokens = key.split(' ');
    for (let i = 1; i <= tokens.length; i++) {
      const prefix = tokens.slice(0, i).join(' ');
      prefixes.add(prefix);

      const parent = tokens.slice(0, i - 1).join(' ');
      const nextSan = tokens[i - 1];
      let children = childMap.get(parent);
      if (!children) {
        children = new Map();
        childMap.set(parent, children);
      }

      const existing = children.get(nextSan);
      const exactMatch = OPENINGS_BY_MOVES[prefix];
      if (exactMatch) {
        children.set(nextSan, { opening: exactMatch, depth: i });
      } else if (!existing || tokens.length < existing.depth) {
        children.set(nextSan, { opening, depth: tokens.length });
      }
    }
  }

  const continuations = new Map<string, OpeningContinuation[]>();
  for (const [parent, children] of childMap.entries()) {
    const list: OpeningContinuation[] = [];
    for (const [san, entry] of children.entries()) {
      list.push({ san, eco: entry.opening.eco, name: entry.opening.name });
    }
    continuations.set(parent, list);
  }

  cachedBookIndex = { prefixes, continuations };
  return cachedBookIndex;
}

/**
 * Returns how many initial plies of `moves` follow a known opening book line.
 */
export function getBookDepth(moves: string[]): number {
  if (moves.length === 0) return 0;
  const { prefixes } = getBookIndex();
  let depth = 0;
  for (let i = 1; i <= moves.length; i++) {
    const key = moves.slice(0, i).join(' ');
    if (prefixes.has(key)) {
      depth = i;
    } else {
      break;
    }
  }
  return depth;
}

/**
 * Returns known opening book continuations (next moves) from the given SAN move prefix.
 */
export function getOpeningContinuations(moves: string[]): OpeningContinuation[] {
  const { continuations } = getBookIndex();
  const key = moves.join(' ');
  const list = continuations.get(key);
  return list ? list.map((item) => ({ ...item })) : [];
}
