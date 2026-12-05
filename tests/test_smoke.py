from hackathon_winner_blunder import greet


def test_greet_default() -> None:
    assert greet() == "Hello, world!"


def test_greet_name() -> None:
    assert greet("hackathon") == "Hello, hackathon!"
