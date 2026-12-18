from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Literal


class NewGameRequest(BaseModel):
    league: str = "LEC"
    overwrite: bool = False


class SignERLPlayerRequest(BaseModel):
    player_id: str = Field(min_length=1, max_length=100)
    offered_salary: int = Field(ge=0, le=50_000_000)


class PlayoffsGameRequest(BaseModel):
    match_id: str = Field(min_length=1, max_length=100)
    user_draft: Optional[Dict] = None


class SimulateMatchRequest(BaseModel):
    match_id: str = Field(min_length=1, max_length=100)
    user_draft: Optional[Dict] = None


class NegotiationOffer(BaseModel):
    player_id: str = Field(min_length=1, max_length=100)
    offered_amount: int = Field(ge=0, le=50_000_000)
    offered_salary: Optional[int] = Field(default=None, ge=0, le=50_000_000)
    contract_years: int = Field(default=2, ge=1, le=5)
    clauses: Optional[List[str]] = []
    player_to_swap_id: Optional[str] = None
    is_counter_offer: bool = False
    roster_role: Literal["starter", "reserve"] = "starter"
    list_replaced_player: bool = False


class MarketListing(BaseModel):
    listed: bool = True
    asking_price: Optional[int] = Field(default=None, ge=0, le=50_000_000)


class MarketProposal(BaseModel):
    team_id: Optional[str] = None


class MarketAdvance(BaseModel):
    expected_round: int = Field(ge=1, le=3)


class CounterOfferBody(BaseModel):
    counter_amount: int = Field(ge=0, le=50_000_000)


class DraftStartRequest(BaseModel):
    match_id: Optional[str] = None
    patch: Optional[str] = Field(default=None, pattern=r"^\d{1,2}\.\d{1,2}$")


class DraftAction(BaseModel):
    action: str  # "ban" or "pick"
    champion: str
    position: Optional[str] = None


class TrainingRequest(BaseModel):
    player_id: str
    training_type: str  # scrims, vod_review, bootcamp, rest


class TrainingPlanRequest(BaseModel):
    player_id: str
    training_type: str  # scrims, vod_review, bootcamp, rest, or "" to clear


class TeamTrainingPlanRequest(BaseModel):
    training_type: str  # scrims, vod_review, bootcamp, rest, or "" to clear


class WeeklyTrainingSession(BaseModel):
    fearless: bool = False
    activity: Literal["off", "scrims", "vod_review", "bootcamp", "rest"]
    focus_lane: Literal["top", "mid", "bot"] = "mid"
    picks: Dict[str, str] = Field(default_factory=dict)


class WeeklyTrainingRequest(BaseModel):
    season: int
    split: int
    week: int = Field(ge=1)
    repeat: bool = False
    sessions: List[WeeklyTrainingSession] = Field(min_length=3, max_length=3)


class RosterSwapRequest(BaseModel):
    player1_id: str
    player2_id: str


class IntlSimRequest(BaseModel):
    match_id: str
    user_draft: Optional[dict] = None


class _Mp2CreateBody(BaseModel):
    league: str
    username: str


class _Mp2JoinBody(BaseModel):
    code: str
    username: str


class _Mp2TeamBody(BaseModel):
    token: str
    team_id: str


class _Mp2ReadyBody(BaseModel):
    token: str
    action: str


class _Mp2DraftStartBody(BaseModel):
    token: str
    match_id: str


class _Mp2DraftActionBody(BaseModel):
    token: str
    action: str  # "ban" | "pick"
    champion: str
    position: str | None = None
