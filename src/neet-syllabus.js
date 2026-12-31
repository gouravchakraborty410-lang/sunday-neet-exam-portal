// Official NMC NEET (UG) syllabus organized Subject -> Chapter -> Topic (Class 11 & 12 NCERT).
// Deleted chapters/topics removed by NMC (2024–2026) are intentionally excluded.

export const NEET_SYLLABUS = [
  {
    id: 'Physics',
    label: 'Physics',
    shortLabel: 'Physics',
    tagline: '20 NMC Units · Mechanics, Electrodynamics, Optics & Modern Physics',
    accent: 'indigo',
    chapters: [
      {
        id: 'phy-units-measurements',
        name: 'Units and Measurements',
        classLevel: '11',
        unit: 'Unit 1',
        topics: [
          'SI Units & Fundamental/Derived Quantities',
          'Least Count & Significant Figures',
          'Errors in Measurements',
          'Dimensional Analysis & Applications',
        ],
      },
      {
        id: 'phy-motion-straight-line',
        name: 'Motion in a Straight Line',
        classLevel: '11',
        unit: 'Unit 2',
        topics: [
          'Frame of Reference, Distance & Displacement',
          'Speed, Velocity & Average Velocity',
          'Position–Time & Velocity–Time Graphs',
          'Uniformly Accelerated Motion & Equations',
          'Relative Velocity (1D)',
        ],
      },
      {
        id: 'phy-motion-plane',
        name: 'Motion in a Plane',
        classLevel: '11',
        unit: 'Unit 2',
        topics: [
          'Scalars, Vectors & Unit Vectors',
          'Vector Addition, Subtraction & Resolution',
          'Dot & Cross Products',
          'Projectile Motion',
          'Uniform Circular Motion',
          'Relative Velocity (2D)',
        ],
      },
      {
        id: 'phy-laws-of-motion',
        name: 'Laws of Motion',
        classLevel: '11',
        unit: 'Unit 3',
        topics: [
          'Force, Inertia & Newton’s Laws of Motion',
          'Linear Momentum, Impulse & Conservation',
          'Equilibrium of Concurrent Forces',
          'Static, Kinetic & Rolling Friction',
          'Dynamics of Circular Motion & Banked Roads',
        ],
      },
      {
        id: 'phy-circular-motion',
        name: 'Circular Motion',
        classLevel: '11',
        unit: 'Unit 2–3',
        topics: [
          'Uniform Circular Motion (UCM)',
          'Non-Uniform Circular Motion (NUCM)',
          'Centripetal Force Basics',
          'Death Well & Rotor',
          'Turn on Level Circular Road',
          'Bending of Cyclist',
          'Banking of Road',
          'Conical Pendulum, Flask & Bowl',
          'Assertion & Reason (Extra Edge)',
          'NEET Previous Year Questions (PYQ)',
        ],
      },
      {
        id: 'phy-work-energy-power',
        name: 'Work, Energy and Power',
        classLevel: '11',
        unit: 'Unit 4',
        topics: [
          'Work by Constant & Variable Forces',
          'Kinetic & Potential Energy',
          'Work–Energy Theorem',
          'Potential Energy of a Spring & Conservation',
          'Power',
          'Motion in a Vertical Circle',
          'Elastic & Inelastic Collisions (1D & 2D)',
        ],
      },
      {
        id: 'phy-rotational-motion',
        name: 'System of Particles and Rotational Motion',
        classLevel: '11',
        unit: 'Unit 5',
        topics: [
          'Centre of Mass (Two-Particle & Rigid Body)',
          'Torque & Angular Momentum',
          'Conservation of Angular Momentum',
          'Moment of Inertia & Radius of Gyration',
          'Parallel & Perpendicular Axes Theorems',
          'Equilibrium & Equations of Rotational Motion',
        ],
      },
      {
        id: 'phy-gravitation',
        name: 'Gravitation',
        classLevel: '11',
        unit: 'Unit 6',
        topics: [
          'Universal Law of Gravitation',
          'Acceleration Due to Gravity (Altitude & Depth)',
          'Kepler’s Laws of Planetary Motion',
          'Gravitational Potential & Potential Energy',
          'Escape Velocity & Orbital Velocity',
          'Time Period & Energy of Satellites',
        ],
      },
      {
        id: 'phy-mechanical-solids',
        name: 'Mechanical Properties of Solids',
        classLevel: '11',
        unit: 'Unit 7',
        topics: [
          'Young’s Modulus',
          'Work Done in Stretching a Wire',
          'Bulk Modulus',
          'Rigidity Modulus',
          'Experimental Skill',
          'NEET Previous Year Questions (PYQ)',
        ],
      },
      {
        id: 'phy-mechanical-fluids',
        name: 'Mechanical Properties of Fluids',
        classLevel: '11',
        unit: 'Unit 7',
        topics: [
          'Fluid Pressure & Pascal’s Law',
          'Viscosity, Stokes’ Law & Terminal Velocity',
          'Streamline, Turbulent Flow & Critical Velocity',
          'Bernoulli’s Principle & Applications',
          'Surface Energy, Surface Tension & Angle of Contact',
          'Excess Pressure, Drops, Bubbles & Capillary Rise',
        ],
      },
      {
        id: 'phy-thermal-properties',
        name: 'Thermal Properties of Matter',
        classLevel: '11',
        unit: 'Unit 7',
        topics: [
          'Heat, Temperature & Thermal Expansion',
          'Specific Heat Capacity & Calorimetry',
          'Change of State & Latent Heat',
          'Conduction, Convection & Radiation',
        ],
      },
      {
        id: 'phy-thermodynamics',
        name: 'Thermodynamics',
        classLevel: '11',
        unit: 'Unit 8',
        topics: [
          'Thermal Equilibrium & Zeroth Law',
          'Heat, Work, Internal Energy & First Law',
          'Isothermal & Adiabatic Processes',
          'Second Law & Reversible/Irreversible Processes',
        ],
      },
      {
        id: 'phy-kinetic-theory',
        name: 'Kinetic Theory',
        classLevel: '11',
        unit: 'Unit 9',
        topics: [
          'Equation of State of a Perfect Gas',
          'Kinetic Theory Pressure & RMS Speed',
          'Kinetic Interpretation of Temperature',
          'Degrees of Freedom & Equipartition of Energy',
          'Specific Heat Capacities & Mean Free Path',
        ],
      },
      {
        id: 'phy-oscillations',
        name: 'Oscillations',
        classLevel: '11',
        unit: 'Unit 10',
        topics: [
          'Periodic Motion, Time Period & Frequency',
          'Simple Harmonic Motion (SHM) & Phase',
          'Oscillations of a Spring & Force Constant',
          'Kinetic & Potential Energy in SHM',
          'Simple Pendulum',
        ],
      },
      {
        id: 'phy-waves',
        name: 'Waves',
        classLevel: '11',
        unit: 'Unit 10',
        topics: [
          'Longitudinal & Transverse Waves',
          'Speed & Displacement Relation of Travelling Wave',
          'Superposition & Reflection of Waves',
          'Standing Waves in Strings & Organ Pipes',
          'Fundamental Mode, Harmonics & Beats',
        ],
      },
      {
        id: 'phy-electric-charges',
        name: 'Electric Charges and Fields',
        classLevel: '12',
        unit: 'Unit 11',
        topics: [
          'Conservation of Charge & Coulomb’s Law',
          'Electric Field, Field Lines & Superposition',
          'Electric Dipole, Torque & Dipole Field',
          'Electric Flux & Gauss’s Law Applications',
        ],
      },
      {
        id: 'phy-electrostatic-potential',
        name: 'Electrostatic Potential and Capacitance',
        classLevel: '12',
        unit: 'Unit 11',
        topics: [
          'Electric Potential & Equipotential Surfaces',
          'Electrostatic Potential Energy',
          'Conductors, Insulators & Dielectrics',
          'Capacitors, Parallel Plate & Combinations',
          'Energy Stored in a Capacitor',
        ],
      },
      {
        id: 'phy-current-electricity',
        name: 'Current Electricity',
        classLevel: '12',
        unit: 'Unit 12',
        topics: [
          'Drift Velocity, Mobility & Ohm’s Law',
          'Resistance, Resistivity & Temperature Dependence',
          'Series/Parallel Resistors & Electrical Power',
          'Cells, EMF, Internal Resistance & Combinations',
          'Kirchhoff’s Laws',
          'Wheatstone Bridge & Metre Bridge',
        ],
      },
      {
        id: 'phy-moving-charges-magnetism',
        name: 'Moving Charges and Magnetism',
        classLevel: '12',
        unit: 'Unit 13',
        topics: [
          'Biot–Savart Law & Circular Loop Field',
          'Ampere’s Circuital Law & Solenoid',
          'Lorentz Force on Moving Charge',
          'Force on Current-Carrying Conductor & Parallel Wires',
          'Torque on Current Loop & Magnetic Dipole',
          'Moving-Coil Galvanometer & Conversions',
        ],
      },
      {
        id: 'phy-magnetism-matter',
        name: 'Magnetism and Matter',
        classLevel: '12',
        unit: 'Unit 13',
        topics: [
          'Bar Magnet as Equivalent Solenoid',
          'Magnetic Field Lines & Dipole Torque',
          'Para-, Dia- & Ferromagnetic Substances',
          'Effect of Temperature on Magnetic Properties',
        ],
      },
      {
        id: 'phy-emi',
        name: 'Electromagnetic Induction',
        classLevel: '12',
        unit: 'Unit 14',
        topics: [
          'Magnetic Flux & Faraday’s Law',
          'Lenz’s Law & Motional EMF',
          'Eddy Currents',
          'Self & Mutual Inductance',
        ],
      },
      {
        id: 'phy-ac',
        name: 'Alternating Current',
        classLevel: '12',
        unit: 'Unit 14',
        topics: [
          'Peak & RMS Values of AC',
          'Reactance, Impedance & LCR Series Circuit',
          'Resonance & Power in AC Circuits',
          'Wattless Current',
          'AC Generator & Transformer',
        ],
      },
      {
        id: 'phy-em-waves',
        name: 'Electromagnetic Waves',
        classLevel: '12',
        unit: 'Unit 15',
        topics: [
          'Displacement Current',
          'Characteristics & Transverse Nature of EM Waves',
          'Electromagnetic Spectrum & Applications',
        ],
      },
      {
        id: 'phy-ray-optics',
        name: 'Ray Optics and Optical Instruments',
        classLevel: '12',
        unit: 'Unit 16',
        topics: [
          'Reflection & Spherical Mirror Formula',
          'Refraction & Total Internal Reflection (TIR)',
          'Spherical Surfaces, Thin Lenses & Lens Maker’s Formula',
          'Magnification, Power & Combination of Lenses',
          'Refraction Through a Prism',
          'Microscope & Astronomical Telescope',
        ],
      },
      {
        id: 'phy-wave-optics',
        name: 'Wave Optics',
        classLevel: '12',
        unit: 'Unit 16',
        topics: [
          'Wavefront & Huygens’ Principle',
          'Coherent Sources & Young’s Double-Slit Experiment',
          'Diffraction Due to a Single Slit',
          'Polarisation, Brewster’s Law & Polaroids',
        ],
      },
      {
        id: 'phy-dual-nature',
        name: 'Dual Nature of Radiation and Matter',
        classLevel: '12',
        unit: 'Unit 17',
        topics: [
          'Photoelectric Effect (Hertz & Lenard Observations)',
          'Einstein’s Photoelectric Equation',
          'Particle Nature of Light (Photon)',
          'de Broglie Relation & Matter Waves',
        ],
      },
      {
        id: 'phy-atoms',
        name: 'Atoms',
        classLevel: '12',
        unit: 'Unit 18',
        topics: [
          'Alpha-Particle Scattering & Rutherford Model',
          'Bohr Model of Hydrogen Atom',
          'Energy Levels & Hydrogen Spectrum',
        ],
      },
      {
        id: 'phy-nuclei',
        name: 'Nuclei',
        classLevel: '12',
        unit: 'Unit 18',
        topics: [
          'Composition, Size & Density of Nucleus',
          'Mass–Energy Relation & Mass Defect',
          'Binding Energy per Nucleon',
          'Nuclear Fission & Fusion',
        ],
      },
      {
        id: 'phy-semiconductors',
        name: 'Semiconductor Electronics',
        classLevel: '12',
        unit: 'Unit 19',
        topics: [
          'Conductors, Semiconductors & Insulators',
          'Intrinsic & Extrinsic Semiconductors',
          'p–n Junction Diode & I–V Characteristics',
          'Half-Wave & Full-Wave Rectifiers',
          'LED, Photodiode, Solar Cell & Zener Diode',
          'Logic Gates (OR, AND, NOT, NAND, NOR)',
        ],
      },
      {
        id: 'phy-experimental-skills',
        name: 'Experimental Skills',
        classLevel: '11–12',
        unit: 'Unit 20',
        topics: [
          'Vernier Callipers & Screw Gauge',
          'Simple Pendulum & Metre Scale Experiments',
          'Young’s Modulus, Surface Tension & Viscosity',
          'Resonance Tube & Specific Heat Capacity',
          'Metre Bridge, Ohm’s Law & Galvanometer',
          'Mirror/Lens Focal Length, Prism & Diode Curves',
        ],
      },
    ],
  },
  {
    id: 'Chemistry',
    label: 'Chemistry',
    shortLabel: 'Chemistry',
    tagline: '20 NMC Units · Physical, Inorganic & Organic Chemistry',
    accent: 'amber',
    chapters: [
      {
        id: 'che-basic-concepts',
        name: 'Some Basic Concepts of Chemistry',
        classLevel: '11',
        unit: 'Unit 1',
        branch: 'Physical',
        topics: [
          'Laws of Chemical Combination & Dalton’s Theory',
          'Atomic & Molecular Masses',
          'Mole Concept & Molar Mass',
          'Percentage Composition, Empirical & Molecular Formula',
          'Stoichiometry & Limiting Reagent',
        ],
      },
      {
        id: 'che-structure-of-atom',
        name: 'Structure of Atom',
        classLevel: '11',
        unit: 'Unit 2',
        branch: 'Physical',
        topics: [
          'Electromagnetic Radiation & Hydrogen Spectrum',
          'Bohr Model & Limitations',
          'de Broglie Wavelength & Heisenberg Uncertainty',
          'Quantum Numbers & Shapes of Orbitals',
          'Aufbau, Pauli & Hund’s Rule Configurations',
        ],
      },
      {
        id: 'che-chemical-bonding',
        name: 'Chemical Bonding and Molecular Structure',
        classLevel: '11',
        unit: 'Unit 3',
        branch: 'Physical',
        topics: [
          'Ionic Bond, Lattice Enthalpy & Fajans’ Rules',
          'Covalent Bond, Dipole Moment & Polarity',
          'VSEPR Theory & Molecular Geometry',
          'Valence Bond Theory & Hybridisation',
          'Resonance',
          'Molecular Orbital Theory (Bond Order & Magnetism)',
          'Hydrogen Bonding',
        ],
      },
      {
        id: 'che-thermodynamics',
        name: 'Chemical Thermodynamics',
        classLevel: '11',
        unit: 'Unit 4',
        branch: 'Physical',
        topics: [
          'System, Surroundings & State Functions',
          'First Law, Internal Energy & Enthalpy',
          'Hess’s Law & Bond Enthalpies',
          'Entropy & Second Law of Thermodynamics',
          'Gibbs Energy, Spontaneity & Equilibrium Constant',
        ],
      },
      {
        id: 'che-equilibrium',
        name: 'Equilibrium',
        classLevel: '11',
        unit: 'Unit 6',
        branch: 'Physical',
        topics: [
          'Physical & Chemical Equilibrium (Kp & Kc)',
          'Le Chatelier’s Principle',
          'Acids, Bases (Arrhenius, Brønsted, Lewis)',
          'pH, pKa, Weak Electrolytes & Common-Ion Effect',
          'Salt Hydrolysis & Buffer Solutions',
          'Solubility Product (Ksp)',
        ],
      },
      {
        id: 'che-redox',
        name: 'Redox Reactions',
        classLevel: '11',
        unit: 'Unit 7',
        branch: 'Physical',
        topics: [
          'Oxidation & Reduction Concepts',
          'Oxidation Number Rules',
          'Balancing Redox Reactions',
          'Disproportionation Reactions',
        ],
      },
      {
        id: 'che-solutions',
        name: 'Solutions',
        classLevel: '12',
        unit: 'Unit 5',
        branch: 'Physical',
        topics: [
          'Concentration Terms (Molarity, Molality, Mole Fraction)',
          'Henry’s Law & Raoult’s Law',
          'Ideal & Non-Ideal Solutions',
          'Colligative Properties (RLVP, ΔTb, ΔTf, π)',
          'Abnormal Molar Mass & van ’t Hoff Factor',
        ],
      },
      {
        id: 'che-electrochemistry',
        name: 'Electrochemistry',
        classLevel: '12',
        unit: 'Unit 7',
        branch: 'Physical',
        topics: [
          'Electrolytic Conductance & Kohlrausch’s Law',
          'Galvanic Cells & Standard Electrode Potential',
          'Nernst Equation & Cell EMF',
          'Electrolysis & Faraday’s Laws',
          'Dry Cell, Lead Accumulator & Fuel Cells',
        ],
      },
      {
        id: 'che-kinetics',
        name: 'Chemical Kinetics',
        classLevel: '12',
        unit: 'Unit 8',
        branch: 'Physical',
        topics: [
          'Rate of Reaction & Factors Affecting Rate',
          'Order, Molecularity & Rate Law',
          'Zero- & First-Order Integrated Equations',
          'Half-Life Calculations',
          'Arrhenius Equation & Activation Energy',
          'Collision Theory',
        ],
      },
      {
        id: 'che-periodicity',
        name: 'Classification of Elements and Periodicity in Properties',
        classLevel: '11',
        unit: 'Unit 9',
        branch: 'Inorganic',
        topics: [
          'Modern Periodic Law & Blocks (s, p, d, f)',
          'Atomic & Ionic Radii Trends',
          'Ionisation Enthalpy & Electron Gain Enthalpy',
          'Electronegativity & Oxidation States',
        ],
      },
      {
        id: 'che-p-block',
        name: 'p-Block Elements',
        classLevel: '11–12',
        unit: 'Unit 10',
        branch: 'Inorganic',
        topics: [
          'Groups 13 & 14 (Electronic Config & Trends)',
          'Groups 15 & 16 (Oxidation States & Trends)',
          'Groups 17 & 18 (Halogens & Noble Gases)',
          'Anomalous Behaviour of First Elements',
        ],
      },
      {
        id: 'che-d-f-block',
        name: 'd- and f-Block Elements',
        classLevel: '12',
        unit: 'Unit 11',
        branch: 'Inorganic',
        topics: [
          'Transition Elements & Periodic Trends',
          'Colour, Magnetism, Catalysis & Alloys',
          'K₂Cr₂O₇ and KMnO₄ Properties',
          'Lanthanoid Contraction & Actinoids',
        ],
      },
      {
        id: 'che-coordination',
        name: 'Coordination Compounds',
        classLevel: '12',
        unit: 'Unit 12',
        branch: 'Inorganic',
        topics: [
          'Werner’s Theory, Ligands & Denticity',
          'IUPAC Nomenclature',
          'Isomerism (Structural & Stereoisomerism)',
          'Valence Bond Theory (VBT)',
          'Crystal Field Theory (CFT), Colour & Magnetism',
          'Applications of Coordination Compounds',
        ],
      },
      {
        id: 'che-purification',
        name: 'Purification and Characterisation of Organic Compounds',
        classLevel: '11',
        unit: 'Unit 13',
        branch: 'Organic',
        topics: [
          'Crystallisation, Sublimation, Distillation & Extraction',
          'Chromatography',
          'Qualitative Analysis (N, S, P & Halogens)',
          'Quantitative Estimation (C, H, N, S, P, Halogens)',
        ],
      },
      {
        id: 'che-goc',
        name: 'Some Basic Principles of Organic Chemistry',
        classLevel: '11',
        unit: 'Unit 14',
        branch: 'Organic',
        topics: [
          'Tetravalency, Hybridisation & Functional Groups',
          'IUPAC Nomenclature & Isomerism',
          'Homolytic/Heterolytic Fission & Intermediates',
          'Inductive, Resonance, Electromeric & Hyperconjugation',
          'Types of Organic Reactions',
        ],
      },
      {
        id: 'che-hydrocarbons',
        name: 'Hydrocarbons',
        classLevel: '11',
        unit: 'Unit 15',
        branch: 'Organic',
        topics: [
          'Alkanes & Conformations',
          'Alkenes, Geometric Isomerism & Electrophilic Addition',
          'Alkynes & Acidic Character',
          'Benzene, Aromaticity & Electrophilic Substitution',
          'Friedel–Crafts & Directive Influence',
        ],
      },
      {
        id: 'che-haloalkanes',
        name: 'Haloalkanes and Haloarenes',
        classLevel: '12',
        unit: 'Unit 16',
        branch: 'Organic',
        topics: [
          'Nature of C–X Bond & Preparation',
          'SN1 & SN2 Substitution Mechanisms',
          'Elimination Reactions & Optical Activity',
          'Haloarenes & Electrophilic Substitution',
          'Chloroform, Iodoform, Freons & DDT',
        ],
      },
      {
        id: 'che-alcohols-phenols-ethers',
        name: 'Alcohols, Phenols and Ethers',
        classLevel: '12',
        unit: 'Unit 17',
        branch: 'Organic',
        topics: [
          'Preparation & Identification of 1°, 2°, 3° Alcohols',
          'Dehydration of Alcohols',
          'Acidity & Reactions of Phenols (Reimer–Tiemann, Kolbe)',
          'Preparation & Cleavage of Ethers',
        ],
      },
      {
        id: 'che-aldehydes-ketones-acids',
        name: 'Aldehydes, Ketones and Carboxylic Acids',
        classLevel: '12',
        unit: 'Unit 17',
        branch: 'Organic',
        topics: [
          'Nucleophilic Addition to Carbonyl Group',
          'Aldol Condensation & Cannizzaro Reaction',
          'Haloform & Distinguishing Tests (Tollens, Fehling)',
          'Carboxylic Acids & Acidity Trends',
        ],
      },
      {
        id: 'che-amines',
        name: 'Amines',
        classLevel: '12',
        unit: 'Unit 18',
        branch: 'Organic',
        topics: [
          'Classification, Preparation & Basicity of Amines',
          'Identification of 1°, 2°, 3° Amines',
          'Diazonium Salts in Organic Synthesis',
        ],
      },
      {
        id: 'che-biomolecules',
        name: 'Biomolecules (Chemistry)',
        classLevel: '12',
        unit: 'Unit 19',
        branch: 'Organic',
        topics: [
          'Carbohydrates (Glucose, Fructose, Disaccharides)',
          'Proteins, Amino Acids & Structure',
          'Enzymes & Vitamins',
          'Nucleic Acids & Hormones',
        ],
      },
      {
        id: 'che-practical-chemistry',
        name: 'Principles Related to Practical Chemistry',
        classLevel: '12',
        unit: 'Unit 20',
        branch: 'Organic',
        topics: [
          'Functional Group Detection Tests',
          'Inorganic Preparations (Mohr’s Salt, Potash Alum)',
          'Organic Preparations (Acetanilide, Iodoform)',
          'Acid–Base & Redox Titrations',
          'Qualitative Salt Analysis (Cations & Anions)',
        ],
      },
    ],
  },
  {
    id: 'Botany',
    label: 'Botany',
    shortLabel: 'Botany',
    tagline: '17 NCERT Chapters · Plant Diversity, Physiology, Genetics & Ecology',
    accent: 'teal',
    chapters: [
      {
        id: 'bot-living-world',
        name: 'The Living World',
        classLevel: '11',
        unit: 'Unit 1',
        topics: [
          'Biodiversity & Need for Classification',
          'Taxonomy & Systematics',
          'Species Concept & Taxonomic Hierarchy',
          'Binomial Nomenclature',
        ],
      },
      {
        id: 'bot-biological-classification',
        name: 'Biological Classification',
        classLevel: '11',
        unit: 'Unit 1',
        topics: [
          'Five-Kingdom Classification',
          'Kingdom Monera (Archaebacteria & Eubacteria)',
          'Kingdom Protista',
          'Kingdom Fungi',
          'Viruses, Viroids, Prions & Lichens',
        ],
      },
      {
        id: 'bot-plant-kingdom',
        name: 'Plant Kingdom',
        classLevel: '11',
        unit: 'Unit 1',
        topics: [
          'Algae (Chlorophyceae, Phaeophyceae, Rhodophyceae)',
          'Bryophytes',
          'Pteridophytes',
          'Gymnosperms',
        ],
      },
      {
        id: 'bot-morphology',
        name: 'Morphology of Flowering Plants',
        classLevel: '11',
        unit: 'Unit 2',
        topics: [
          'Root, Stem & Leaf Modifications',
          'Inflorescence Types',
          'Flower, Aestivation & Placentation',
          'Fruit & Seed Structure',
          'Important Angiosperm Families (Malvaceae, Solanaceae, Fabaceae, etc.)',
        ],
      },
      {
        id: 'bot-anatomy',
        name: 'Anatomy of Flowering Plants',
        classLevel: '11',
        unit: 'Unit 2',
        topics: [
          'Tissue Systems (Epidermal, Ground, Vascular)',
          'Anatomy of Dicot & Monocot Root',
          'Anatomy of Dicot & Monocot Stem',
          'Anatomy of Dicot & Monocot Leaf',
        ],
      },
      {
        id: 'bot-cell-unit',
        name: 'Cell: The Unit of Life',
        classLevel: '11',
        unit: 'Unit 3',
        topics: [
          'Cell Theory & Prokaryotic Cells',
          'Cell Envelope, Plasma Membrane & Cell Wall',
          'Endomembrane System (ER, Golgi, Lysosome, Vacuole)',
          'Mitochondria & Plastids',
          'Ribosomes, Cytoskeleton, Cilia & Flagella',
          'Nucleus & Chromosomes',
        ],
      },
      {
        id: 'bot-cell-cycle',
        name: 'Cell Cycle and Cell Division',
        classLevel: '11',
        unit: 'Unit 3',
        topics: [
          'Phases of Cell Cycle (G1, S, G2, M)',
          'Mitosis & Cytokinesis',
          'Meiosis I & Meiosis II',
          'Significance of Mitosis & Meiosis',
        ],
      },
      {
        id: 'bot-photosynthesis',
        name: 'Photosynthesis in Higher Plants',
        classLevel: '11',
        unit: 'Unit 4',
        topics: [
          'Historical Discoveries',
          'Site of Photosynthesis',
          'Photosynthetic Pigments',
          'Light Reaction',
          'Chemiosmotic Hypothesis',
          'Calvin Cycle',
          'C4 Pathway & Photorespiration',
          'Factors Affecting Photosynthesis',
        ],
      },
      {
        id: 'bot-respiration',
        name: 'Respiration in Plants',
        classLevel: '11',
        unit: 'Unit 4',
        topics: [
          'Glycolysis (EMP Pathway)',
          'Fermentation (Anaerobic Respiration)',
          'Link Reaction & Krebs (TCA) Cycle',
          'Electron Transport System & ATP Yield',
          'Amphibolic Pathway & Respiratory Quotient (RQ)',
        ],
      },
      {
        id: 'bot-plant-growth',
        name: 'Plant Growth and Development',
        classLevel: '11',
        unit: 'Unit 4',
        topics: [
          'Seed Germination & Phases of Growth',
          'Growth Rates & Conditions',
          'Differentiation, Dedifferentiation & Redifferentiation',
          'Plant Growth Regulators (Auxin, GA, Cytokinin, Ethylene, ABA)',
        ],
      },
      {
        id: 'bot-sexual-reproduction-plants',
        name: 'Sexual Reproduction in Flowering Plants',
        classLevel: '12',
        unit: 'Unit 6',
        topics: [
          'Flower Structure, Stamen & Pollen Grain',
          'Pistil, Ovule & Embryo Sac',
          'Pollination & Outbreeding Devices',
          'Pollen–Pistil Interaction & Double Fertilisation',
          'Endosperm, Embryo, Seed & Fruit Development',
          'Apomixis & Polyembryony',
        ],
      },
      {
        id: 'bot-inheritance-variation',
        name: 'Principles of Inheritance and Variation',
        classLevel: '12',
        unit: 'Unit 7',
        topics: [
          'Mendelian Laws & Monohybrid/Dihybrid Crosses',
          'Incomplete Dominance, Codominance & Multiple Alleles',
          'Chromosomal Theory, Linkage & Recombination',
          'Sex Determination',
          'Pedigree Analysis & Genetic Disorders',
        ],
      },
      {
        id: 'bot-molecular-inheritance',
        name: 'Molecular Basis of Inheritance',
        classLevel: '12',
        unit: 'Unit 7',
        topics: [
          'DNA Structure, Packaging & Genetic Material Proofs',
          'DNA Replication',
          'Transcription & Post-Transcriptional Processing',
          'Genetic Code & Translation',
          'Lac Operon & Gene Regulation',
          'Human Genome Project & DNA Fingerprinting',
        ],
      },
      {
        id: 'bot-microbes',
        name: 'Microbes in Human Welfare',
        classLevel: '12',
        unit: 'Unit 8',
        topics: [
          'Household & Industrial Products',
          'Sewage Treatment',
          'Biogas Production',
          'Biocontrol Agents & Biofertilisers',
        ],
      },
      {
        id: 'bot-organisms-populations',
        name: 'Organisms and Populations',
        classLevel: '12',
        unit: 'Unit 10',
        topics: [
          'Population Attributes & Age Pyramids',
          'Population Growth Models (Exponential & Logistic)',
          'Population Interactions (Mutualism, Competition, Predation, Parasitism)',
        ],
      },
      {
        id: 'bot-ecosystem',
        name: 'Ecosystem',
        classLevel: '12',
        unit: 'Unit 10',
        topics: [
          'Ecosystem Structure & Productivity',
          'Decomposition',
          'Energy Flow & Trophic Levels',
          'Ecological Pyramids (Number, Biomass, Energy)',
        ],
      },
      {
        id: 'bot-biodiversity',
        name: 'Biodiversity and Conservation',
        classLevel: '12',
        unit: 'Unit 10',
        topics: [
          'Levels & Patterns of Biodiversity',
          'Loss of Biodiversity (Evil Quartet)',
          'In-Situ Conservation (Hotspots, Sanctuaries, Sacred Groves)',
          'Ex-Situ Conservation & Red Data Book',
        ],
      },
    ],
  },
  {
    id: 'Zoology',
    label: 'Zoology',
    shortLabel: 'Zoology',
    tagline: '15 NCERT Chapters · Animal Diversity, Human Physiology, Biotech & Health',
    accent: 'violet',
    chapters: [
      {
        id: 'zoo-animal-kingdom',
        name: 'Animal Kingdom',
        classLevel: '11',
        unit: 'Unit 1',
        topics: [
          'Basis of Classification (Symmetry, Coelom, Germ Layers)',
          'Non-Chordate Phyla (Porifera to Echinodermata)',
          'Hemichordata & Chordata Features',
          'Vertebrate Classes (Cyclostomata to Mammalia)',
        ],
      },
      {
        id: 'zoo-structural-org-animals',
        name: 'Structural Organisation in Animals',
        classLevel: '11',
        unit: 'Unit 2',
        topics: [
          'Animal Tissues (Epithelial, Connective, Muscular, Neural)',
          'Frog Morphology & Anatomy',
          'Cockroach Morphology & Anatomy',
        ],
      },
      {
        id: 'zoo-biomolecules',
        name: 'Biomolecules',
        classLevel: '11',
        unit: 'Unit 3',
        topics: [
          'Proteins, Carbohydrates, Lipids & Nucleic Acids',
          'Primary & Secondary Metabolites',
          'Protein Structure Levels',
          'Enzymes (Action, Factors & Classification)',
        ],
      },
      {
        id: 'zoo-breathing',
        name: 'Breathing and Exchange of Gases',
        classLevel: '11',
        unit: 'Unit 5',
        topics: [
          'Human Respiratory System & Mechanism of Breathing',
          'Respiratory Volumes & Capacities',
          'Exchange of Gases',
          'Transport of O₂ & CO₂',
          'Regulation & Respiratory Disorders',
        ],
      },
      {
        id: 'zoo-body-fluids',
        name: 'Body Fluids and Circulation',
        classLevel: '11',
        unit: 'Unit 5',
        topics: [
          'Blood Composition, Blood Groups & Coagulation',
          'Lymph & Circulatory Pathways',
          'Human Heart, Cardiac Cycle & ECG',
          'Double Circulation & Regulation',
          'Circulatory Disorders',
        ],
      },
      {
        id: 'zoo-excretory',
        name: 'Excretory Products and their Elimination',
        classLevel: '11',
        unit: 'Unit 5',
        topics: [
          'Modes of Excretion (Ammonotelism, Ureotelism, Uricotelism)',
          'Human Excretory System & Nephron',
          'Urine Formation & Counter-Current Mechanism',
          'Regulation of Kidney Function (RAAS, ADH, ANF)',
          'Disorders & Haemodialysis',
        ],
      },
      {
        id: 'zoo-locomotion',
        name: 'Locomotion and Movement',
        classLevel: '11',
        unit: 'Unit 5',
        topics: [
          'Types of Movement & Muscle Structure',
          'Sliding Filament Theory of Contraction',
          'Skeletal System (Axial & Appendicular)',
          'Joints & Musculoskeletal Disorders',
        ],
      },
      {
        id: 'zoo-neural-control',
        name: 'Neural Control and Coordination',
        classLevel: '11',
        unit: 'Unit 5',
        topics: [
          'Neuron Structure & Types',
          'Generation & Conduction of Nerve Impulse',
          'Synaptic Transmission',
          'Central Nervous System (Brain & Spinal Cord)',
        ],
      },
      {
        id: 'zoo-chemical-coordination',
        name: 'Chemical Coordination and Integration',
        classLevel: '11',
        unit: 'Unit 5',
        topics: [
          'Hypothalamus & Pituitary Gland',
          'Pineal, Thyroid, Parathyroid & Thymus',
          'Adrenal, Pancreas & Gonads',
          'Mechanism of Hormone Action & Disorders',
        ],
      },
      {
        id: 'zoo-human-reproduction',
        name: 'Human Reproduction',
        classLevel: '12',
        unit: 'Unit 6',
        topics: [
          'Male Reproductive System',
          'Female Reproductive System',
          'Gametogenesis',
          'Menstrual Cycle',
          'Fertilisation & Implantation',
          'Pregnancy & Embryonic Development',
          'Parturition & Lactation',
        ],
      },
      {
        id: 'zoo-reproductive-health',
        name: 'Reproductive Health',
        classLevel: '12',
        unit: 'Unit 6',
        topics: [
          'Contraceptive Methods',
          'Medical Termination of Pregnancy (MTP) & Amniocentesis',
          'Sexually Transmitted Infections (STIs)',
          'Infertility & Assisted Reproductive Technologies (ART)',
        ],
      },
      {
        id: 'zoo-evolution',
        name: 'Evolution',
        classLevel: '12',
        unit: 'Unit 7',
        topics: [
          'Origin of Life & Miller–Urey Experiment',
          'Evidences for Evolution',
          'Darwinism & Modern Synthetic Theory',
          'Hardy–Weinberg Principle & Mechanisms',
          'Adaptive Radiation & Human Evolution',
        ],
      },
      {
        id: 'zoo-human-health-disease',
        name: 'Human Health and Disease',
        classLevel: '12',
        unit: 'Unit 8',
        topics: [
          'Common Human Pathogens & Diseases',
          'Innate & Acquired Immunity, Antibodies & Vaccines',
          'Allergies, Autoimmunity & Lymphoid Organs',
          'HIV/AIDS & Cancer',
          'Drug, Alcohol & Tobacco Abuse',
        ],
      },
      {
        id: 'zoo-biotech-principles',
        name: 'Biotechnology: Principles and Processes',
        classLevel: '12',
        unit: 'Unit 9',
        topics: [
          'Restriction Enzymes & Gel Electrophoresis',
          'Cloning Vectors & Competent Host',
          'PCR Amplification',
          'Bioreactors & Downstream Processing',
        ],
      },
      {
        id: 'zoo-biotech-applications',
        name: 'Biotechnology and its Applications',
        classLevel: '12',
        unit: 'Unit 9',
        topics: [
          'Bt Crops & RNA Interference (RNAi)',
          'Genetically Engineered Insulin',
          'Gene Therapy & Molecular Diagnosis',
          'Transgenic Animals, Biosafety & Biopiracy',
        ],
      },
    ],
  },
];

export const TOTAL_SYLLABUS_CHAPTERS = NEET_SYLLABUS.reduce((sum, s) => sum + s.chapters.length, 0);

export function normalizeKey(val) {
  return String(val || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizeTopicKey(val) {
  return normalizeKey(String(val || '').replace(/\([^)]*\)/g, ' '))
    .replace(/\b([a-z]+)iz(ation|ations|ed|ing|e|es)\b/g, '$1is$2');
}

export function slugifyTopic(val) {
  return normalizeKey(val).replace(/\s+/g, '-').slice(0, 48) || 'topic';
}

function findChapterByNameOrId(subjectHint, chapterHint, titleHint, topicsHint = []) {
  const chapterKey = normalizeKey(chapterHint);
  const titleKey = normalizeKey(titleHint);
  const subjKey = normalizeKey(subjectHint);

  const candidateSubjects = NEET_SYLLABUS.filter((s) => {
    if (!subjKey || subjKey === 'biology') return true;
    return normalizeKey(s.id) === subjKey;
  });

  const searchPool = candidateSubjects.length ? candidateSubjects : NEET_SYLLABUS;

  // 1. Exact ID or name match
  if (chapterKey) {
    for (const s of searchPool) {
      const exact = s.chapters.find(
        (c) => normalizeKey(c.id) === chapterKey || normalizeKey(c.name) === chapterKey
      );
      if (exact) return { subject: s.id, chapter: exact };
    }
    for (const s of searchPool) {
      const partial = s.chapters.find(
        (c) =>
          normalizeKey(c.name).includes(chapterKey) || chapterKey.includes(normalizeKey(c.name))
      );
      if (partial) return { subject: s.id, chapter: partial };
    }
  }

  // 2. Match from test title
  if (titleKey) {
    for (const s of searchPool) {
      const fromTitle = s.chapters.find((c) => titleKey.includes(normalizeKey(c.name)));
      if (fromTitle) return { subject: s.id, chapter: fromTitle };
    }
  }

  // 3. Match from question topics
  for (const t of topicsHint) {
    const tKey = normalizeTopicKey(t);
    if (!tKey) continue;
    for (const s of searchPool) {
      const match = s.chapters.find(
        (c) =>
          normalizeKey(c.name) === tKey ||
          c.topics.some((ct) => normalizeTopicKey(ct) === tKey || normalizeTopicKey(ct).includes(tKey))
      );
      if (match) return { subject: s.id, chapter: match };
    }
  }

  return null;
}

export function resolveQuickTestPlacement(qt) {
  const firstSubj = qt.subject || (Array.isArray(qt.subjects) ? qt.subjects[0] : '');
  const matched = findChapterByNameOrId(firstSubj, qt.chapterId || qt.chapter, qt.title, qt.topics || []);
  if (matched) {
    return {
      subject: matched.subject,
      chapterId: matched.chapter.id,
      chapterName: matched.chapter.name,
    };
  }
  return {
    subject: 'General',
    chapterId: `custom-${slugifyTopic(qt.chapter || qt.title || qt.id)}`,
    chapterName: qt.chapter || qt.title || 'General Practice',
  };
}

/**
 * Builds the full Subject -> Chapter -> Topic hierarchy attaching live Quick Tests
 * and computing topic-wise question pools (for instant topic-specific mini-drills).
 */
export function buildSyllabusIndex(quickTests = []) {
  const chapterTestsMap = new Map();
  const chapterTopicPoolMap = new Map();
  const unmappedTests = [];

  for (const qt of quickTests) {
    const placement = resolveQuickTestPlacement(qt);
    if (placement.subject === 'General') {
      unmappedTests.push({ ...qt, placement });
      continue;
    }
    if (!chapterTestsMap.has(placement.chapterId)) {
      chapterTestsMap.set(placement.chapterId, []);
    }
    chapterTestsMap.get(placement.chapterId).push({ ...qt, placement });

    if (!chapterTopicPoolMap.has(placement.chapterId)) {
      chapterTopicPoolMap.set(placement.chapterId, new Map());
    }
    const topicMap = chapterTopicPoolMap.get(placement.chapterId);
    for (const q of qt.questions || []) {
      const rawTopic = String(q?.topic || '').trim();
      if (!rawTopic) continue;
      const tKey = normalizeTopicKey(rawTopic);
      // Skip topics that just repeat the whole chapter name
      if (tKey === normalizeTopicKey(placement.chapterName)) continue;
      if (!topicMap.has(tKey)) {
        topicMap.set(tKey, {
          name: rawTopic,
          questionIds: [],
          questions: [],
          difficulties: { easy: 0, medium: 0, hard: 0 },
          sources: new Set(),
        });
      }
      const pool = topicMap.get(tKey);
      if (!pool.questionIds.includes(q.id)) {
        pool.questionIds.push(q.id);
        pool.questions.push(q);
        const diff = String(q?.difficulty || '').toLowerCase();
        if (diff === 'easy' || diff === 'medium' || diff === 'hard') {
          pool.difficulties[diff] += 1;
        }
        pool.sources.add(qt.id);
      }
    }
  }

  let totalLiveTests = 0;
  let totalQuestions = 0;
  let coveredChapters = 0;

  const subjects = NEET_SYLLABUS.map((subj) => {
    let subjTests = 0;
    let subjQuestions = 0;
    let subjCoveredChapters = 0;

    const chapters = subj.chapters.map((ch) => {
      const tests = chapterTestsMap.get(ch.id) || [];
      const topicMap = chapterTopicPoolMap.get(ch.id) || new Map();
      const chQuestionCount = tests.reduce((s, t) => s + (t.questionCount || 0), 0);
      subjTests += tests.length;
      subjQuestions += chQuestionCount;
      if (tests.length > 0) subjCoveredChapters += 1;

      const usedTopicKeys = new Set();
      const topics = ch.topics.map((topicName, orderIdx) => {
        const tKey = normalizeTopicKey(topicName);
        usedTopicKeys.add(tKey);
        const pool = topicMap.get(tKey);
        return {
          name: topicName,
          slug: slugifyTopic(topicName),
          syllabusOrder: orderIdx,
          questionCount: pool ? pool.questionIds.length : 0,
          questionIds: pool ? pool.questionIds : [],
          questions: pool ? pool.questions : [],
          difficulties: pool ? pool.difficulties : { easy: 0, medium: 0, hard: 0 },
          sourceCount: pool ? pool.sources.size : 0,
          isExtra: false,
        };
      });

      // Include any extra topic tags present in uploaded JSONs that aren't in the static list
      let extraIdx = ch.topics.length;
      for (const [tKey, pool] of topicMap.entries()) {
        if (usedTopicKeys.has(tKey)) continue;
        topics.push({
          name: pool.name,
          slug: slugifyTopic(pool.name),
          syllabusOrder: extraIdx++,
          questionCount: pool.questionIds.length,
          questionIds: pool.questionIds,
          questions: pool.questions,
          difficulties: pool.difficulties,
          sourceCount: pool.sources.size,
          isExtra: true,
        });
      }

      const readyTopicCount = topics.filter((t) => t.questionCount > 0).length;

      return {
        ...ch,
        subject: subj.id,
        tests,
        questionCount: chQuestionCount,
        topics,
        readyTopicCount,
        hasTests: tests.length > 0,
      };
    });

    totalLiveTests += subjTests;
    totalQuestions += subjQuestions;
    coveredChapters += subjCoveredChapters;

    return {
      ...subj,
      chapters,
      testCount: subjTests,
      questionCount: subjQuestions,
      coveredChapterCount: subjCoveredChapters,
      totalChapterCount: chapters.length,
    };
  });

  return {
    subjects,
    unmappedTests,
    totalLiveTests: totalLiveTests + unmappedTests.length,
    totalQuestions: totalQuestions + unmappedTests.reduce((s, t) => s + (t.questionCount || 0), 0),
    coveredChapters,
    totalChapters: TOTAL_SYLLABUS_CHAPTERS,
  };
}
