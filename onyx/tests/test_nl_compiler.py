from core.automation.nl_compiler import compile_nl_routine


def test_nl_compiler_daily_cron() -> None:
    routine = compile_nl_routine("всеки ден в 9 направи кратък оперативен бриф")
    assert routine["trigger_type"] == "cron"
    assert routine["trigger_config"]["cron"] == "0 9 * * *"
    assert routine["prompt_template"]
    assert routine["webhook_slug"]
    assert routine["mode"] == "strategist"


def test_nl_compiler_interval_and_webhook_and_file() -> None:
    interval = compile_nl_routine("на всеки 15 минути провери статуса")
    webhook = compile_nl_routine("пусни webhook когато дойде заявка")
    watch = compile_nl_routine("когато се появи файл в inbox обработи го")
    assert interval["trigger_type"] == "interval"
    assert interval["trigger_config"]["seconds"] == 900
    assert webhook["trigger_type"] == "webhook"
    assert watch["trigger_type"] == "file_watch"
