import random

# Per-region newgen data: (nationality_code, [firstnames], [lastnames], [academy_teams])
_NEWGEN_REGIONS = {
    "LEC": {
        "nationalities": ["FR", "DE", "ES", "PL", "UK", "SE", "DK", "NL", "BE", "FI", "NO", "CZ", "RO", "PT", "IT", "HU", "GR", "TR"],
        "names": {
            "FR": (["Lucas", "Théo", "Hugo", "Nathan", "Tom", "Mathis", "Ethan", "Axel", "Baptiste", "Romain", "Maxime", "Julien", "Antoine", "Clément", "Rémi"],
                   ["Martin", "Bernard", "Leroy", "Dubois", "Moreau", "Simon", "Laurent", "Lefebvre", "Michel", "Garcia"]),
            "DE": (["Leon", "Lukas", "Jonas", "Felix", "Paul", "Finn", "Tim", "Max", "Nico", "Elias", "Jan", "Ben", "Fabian", "Tobias", "Moritz"],
                   ["Müller", "Schmidt", "Schneider", "Fischer", "Weber", "Meyer", "Wagner", "Becker", "Hoffmann", "Koch"]),
            "ES": (["Alejandro", "Daniel", "Pablo", "Álvaro", "Adrián", "Sergio", "Diego", "Rubén", "Miguel", "Javier", "Carlos", "Iñaki", "Pol", "Marc", "Unai"],
                   ["García", "Martínez", "López", "González", "Rodríguez", "Sánchez", "Pérez", "Fernández", "Romero", "Torres"]),
            "PL": (["Michał", "Jakub", "Piotr", "Krzysztof", "Łukasz", "Paweł", "Mateusz", "Kamil", "Bartosz", "Tomasz", "Marcin", "Filip", "Szymon", "Adam", "Karol"],
                   ["Kowalski", "Nowak", "Wiśniewski", "Wójcik", "Kowalczyk", "Kamiński", "Lewandowski", "Zieliński", "Szymański", "Woźniak"]),
            "UK": (["James", "Jack", "Harry", "Oliver", "George", "Noah", "Charlie", "Alfie", "Freddie", "Archie", "Liam", "Ethan", "Logan", "Mason", "Dylan"],
                   ["Smith", "Jones", "Williams", "Taylor", "Brown", "Davies", "Evans", "Wilson", "Thomas", "Roberts"]),
            "SE": (["Erik", "Oscar", "Liam", "William", "Lucas", "Noah", "Elias", "Alexander", "Hugo", "Oliver", "Axel", "Filip", "Isak", "Emil", "Viktor"],
                   ["Johansson", "Eriksson", "Andersson", "Svensson", "Karlsson", "Nilsson", "Larsson", "Petersson", "Lindström", "Gustafsson"]),
            "DK": (["Noah", "William", "Oliver", "Emil", "Mikkel", "Mathias", "Frederik", "Christian", "Magnus", "Rasmus", "Victor", "Johan", "Tobias", "Mads", "Nicolai"],
                   ["Nielsen", "Jensen", "Hansen", "Pedersen", "Andersen", "Christensen", "Larsen", "Sørensen", "Rasmussen", "Petersen"]),
            "NL": (["Lars", "Sander", "Tim", "Joris", "Stijn", "Daan", "Ruben", "Jesse", "Thijs", "Bram", "Luuk", "Jens", "Floris", "Milan", "Nils"],
                   ["de Jong", "Janssen", "de Vries", "van den Berg", "van Dijk", "Bakker", "Visser", "Smit", "Meijer", "Mulder"]),
            "BE": (["Mathieu", "Julien", "Nicolas", "Thomas", "Antoine", "Simon", "Pierre", "Romain", "Axel", "Robin", "Luca", "Kevin", "Arne", "Sven", "Warre"],
                   ["Peeters", "Janssens", "Maes", "Jacobs", "Claeys", "Willems", "Goossens", "Dubois", "Lambert", "Leclercq"]),
        },
        "default_names": (
            ["Alex", "Matteo", "Niko", "Luca", "Sami", "Kalle", "Rasmus", "Tuomas", "Ander", "Blaz", "Patrik", "Andrei", "Cosmin", "Stavros", "Cem"],
            ["Larsen", "Bauer", "Roux", "Costa", "Ionescu", "Kovacs", "Papadopoulos", "Yilmaz", "Ferreira", "Novak"]
        ),
        "teams": ["FNC Academy", "G2 Júnior", "KC Academy", "VIT Academy", "BDS Academy", "SK Prime", "GX Academy", "MAD Academy", "NIP Junior", "BIG Academy"],
    },
    "LCK": {
        "nationalities": ["KR"],
        "names": {
            "KR": (["MinJun", "JunYoung", "SeongMin", "DongHyun", "JaeHyun", "SangHyun", "WooJin", "HyunJun", "JunSeok", "YeongJun",
                    "SiWoo", "HanGyeol", "JunHo", "TaeYang", "SeoJun", "MinSeo", "JinHo", "SungMin", "DaeHyun", "ChangMin"],
                   ["Kim", "Lee", "Park", "Choi", "Jung", "Kang", "Cho", "Yoon", "Im", "Han", "Oh", "Seo", "Kwon", "Shin", "Lim"]),
        },
        "default_names": (
            ["MinJun", "JunYoung", "SeongMin"],
            ["Kim", "Lee", "Park"]
        ),
        "teams": ["T1 Academy", "Gen.G Academy", "KT Academy", "DRX Academy", "HLE Academy", "DK Academy", "FOX Academy", "BRO Academy"],
    },
    "LCS": {
        "nationalities": ["US", "CA", "US", "US", "CA"],  # weighted toward US
        "names": {
            "US": (["Tyler", "Brandon", "Cody", "Ryan", "Nathan", "Jake", "Austin", "Ethan", "Jordan", "Kyle", "Zach", "Spencer", "Derek", "Hunter", "Connor"],
                   ["Johnson", "Williams", "Brown", "Jones", "Davis", "Miller", "Wilson", "Moore", "Taylor", "Anderson", "Thomas", "Jackson", "White", "Harris", "Martin"]),
            "CA": (["Liam", "Noah", "Mason", "Logan", "Lucas", "Ethan", "Oliver", "Aiden", "Jackson", "Carter", "Owen", "Caleb", "Dylan", "Ryan", "Tyler"],
                   ["Smith", "Brown", "Tremblay", "Martin", "Roy", "Wilson", "Taylor", "Thompson", "Campbell", "Anderson"]),
        },
        "default_names": (
            ["Tyler", "Brandon", "Cody", "Ryan", "Nathan"],
            ["Johnson", "Williams", "Brown", "Jones", "Davis"]
        ),
        "teams": ["C9 Academy", "TL Academy", "100 Academy", "FLY Academy", "EG Academy", "SEN Academy", "DSG Academy", "DIG Academy"],
    },
    "LPL": {
        "nationalities": ["CN"],
        "names": {
            "CN": (["WeiLong", "ZiHao", "HaoRan", "JunXuan", "YiMing", "BoWen", "ZhengYu", "HaoJun", "ZiYang", "TianYu",
                    "YuHao", "ZhiYuan", "PengYu", "MingHao", "JunHao", "XiaoLong", "ZhiLong", "YiXuan", "HaoYu", "PeiXuan"],
                   ["Wang", "Li", "Zhang", "Liu", "Chen", "Yang", "Huang", "Zhao", "Wu", "Zhou", "Xu", "Sun", "Ma", "Zhu", "Hu"]),
        },
        "default_names": (
            ["WeiLong", "ZiHao", "HaoRan"],
            ["Wang", "Li", "Zhang"]
        ),
        "teams": ["BLG Academy", "JDG Academy", "EDG Academy", "NIP Academy", "OMG Academy", "WBG Academy", "AL Academy", "TES Academy"],
    },
    "CBLOL": {
        "nationalities": ["BR"],
        "names": {
            "BR": (["Gabriel", "Lucas", "Matheus", "Gustavo", "Pedro", "Rafael", "Felipe", "João", "Vitor", "Bruno",
                    "Leonardo", "Diego", "Caio", "Thiago", "Henrique", "Arthur", "Daniel", "André", "Eduardo", "Vinícius"],
                   ["Silva", "Santos", "Oliveira", "Souza", "Rodrigues", "Ferreira", "Alves", "Pereira", "Lima", "Gomes",
                    "Costa", "Ribeiro", "Martins", "Carvalho", "Almeida", "Lopes", "Sousa", "Fernandes", "Vieira", "Barbosa"]),
        },
        "default_names": (
            ["Gabriel", "Lucas", "Matheus"],
            ["Silva", "Santos", "Oliveira"]
        ),
        "teams": ["LOUD Academy", "paiN Academy", "FURIA Academy", "RED Academy", "Fluxo Academy", "KBM Academy", "Vivo Academy", "INTZ Academy"],
    },
}

def generate_newgen(league: str = "LEC"):
    """Generate a random newgen player with region-appropriate name and nationality."""
    region = _NEWGEN_REGIONS.get(league, _NEWGEN_REGIONS["LEC"])
    nationality = random.choice(region["nationalities"])
    name_data = region["names"].get(nationality, None)
    if name_data:
        first = random.choice(name_data[0])
        last  = random.choice(name_data[1])
    else:
        first = random.choice(region["default_names"][0])
        last  = random.choice(region["default_names"][1])
    # Use initials-style last name for Western regions (matching esports handle style)
    display_name = f"{first} {last[0]}." if league not in ("LCK", "LPL") else f"{first} {last}"

    position  = random.choice(["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"])
    age       = random.randint(16, 19)
    potential = random.randint(75, 95)
    rating    = max(55, potential - random.randint(15, 30))

    return {
        "name":        display_name,
        "position":    position,
        "nationality": nationality,
        "age":         age,
        "rating":      rating,
        "potential":   potential,
        "league":      "Academy",
        "team":        random.choice(region["teams"]),
    }
