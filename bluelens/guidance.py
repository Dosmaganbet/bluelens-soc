"""Analyst-facing rule text in English and Russian.

One source for rule names, explanations, competing hypotheses and next steps.
Reports use it directly; the API serves it so the interface never duplicates it.
"""
from __future__ import annotations

LANGUAGES = ("en", "ru")

GUIDANCE = {
    "en": {
        "rules": {
            "brute_force": {
                "name": "Repeated failures for one account",
                "short": "Repeated failures",
                "subtitle": "One account · one source",
                "metric": "Failed attempts",
                "description": "Repeated failed authentications for the same source IP and account within a sliding time window.",
                "explanation": ("Suspected password guessing: at least {peak} failed logins for the same IP/account "
                                "within {window} seconds (threshold {threshold})."),
                "malicious": "Automated password guessing against this account from the source IP.",
                "benign": [
                    "A user repeatedly mistyping or forgetting a password.",
                    "A client or service retrying stale saved credentials after a password change.",
                    "An authorized authentication test.",
                ],
                "next_steps": ["Check lockout events and whether the failures stopped after a password change."],
            },
            "password_spray": {
                "name": "Possible password spraying",
                "short": "Password spraying",
                "subtitle": "Many accounts · one source",
                "metric": "Distinct accounts",
                "description": "One source IP failing authentication across several distinct accounts within a sliding time window.",
                "explanation": ("Suspected password spraying: failures for at least {peak} distinct accounts from one IP "
                                "within {window} seconds (threshold {threshold}). Passwords are not logged, so spraying "
                                "cannot be confirmed."),
                "malicious": "Password spraying: a small set of passwords tried across many accounts from one source.",
                "benign": [
                    "Shared NAT, VPN or proxy egress combining unrelated users behind one address.",
                    "An identity-provider or application outage causing failures for many users.",
                    "An authorized security assessment.",
                ],
                "next_steps": ["Identify who operates the source address (NAT, VPN, proxy) and list every targeted account."],
            },
            "success_after_failures": {
                "name": "Successful login after repeated failures",
                "short": "Success after failures",
                "subtitle": "Failures → success",
                "metric": "Preceding failures",
                "description": "A successful authentication preceded by failed attempts from the same source IP against the same account.",
                "explanation": ("Suspicious successful login after {peak} earlier failures for the same IP/account "
                                "within {window} seconds (threshold {threshold})."),
                "malicious": "A guessed or stolen credential followed by successful access.",
                "benign": [
                    "The legitimate user corrected a typo or remembered the password.",
                    "A password reset or credential update completed between attempts.",
                    "A service kept retrying until its credentials were updated.",
                ],
                "next_steps": ["Review the session that followed the successful sign-in for unusual activity."],
            },
        },
        "consolidated": "Overlapping qualifying windows are consolidated.",
        "hypothesis": "This is a hypothesis requiring analyst verification, not proof of compromise.",
        "next_steps": [
            "Verify original logs, clock accuracy, account identity and whether testing was authorized.",
            "Correlate with MFA, endpoint and application-session records using approved internal sources.",
            "Ask the account owner through your organization's approved process; document benign explanations.",
            "Escalate confirmed concerns according to the incident-response procedure. This tool performs no containment actions.",
        ],
    },
    "ru": {
        "rules": {
            "brute_force": {
                "name": "Повторные неудачные входы в одну учётную запись",
                "short": "Повторные неудачи",
                "subtitle": "Одна учётная запись · один источник",
                "metric": "Неудачные попытки",
                "description": "Повторные неудачные входы с одного IP-адреса в одну учётную запись в скользящем окне времени.",
                "explanation": ("Подозрение на подбор пароля: не менее {peak} неудачных входов для одной пары IP/учётная запись "
                                "в пределах {window} с (порог {threshold})."),
                "malicious": "Автоматический подбор пароля к этой учётной записи с данного IP-адреса.",
                "benign": [
                    "Пользователь несколько раз ошибся при вводе или забыл пароль.",
                    "Клиент или служба повторяет устаревшие сохранённые учётные данные после смены пароля.",
                    "Санкционированная проверка аутентификации.",
                ],
                "next_steps": ["Проверьте события блокировки учётной записи и прекратились ли ошибки после смены пароля."],
            },
            "password_spray": {
                "name": "Возможное распыление паролей",
                "short": "Распыление паролей",
                "subtitle": "Много учётных записей · один источник",
                "metric": "Разных учётных записей",
                "description": "Один IP-адрес получает отказы при входе в несколько разных учётных записей в скользящем окне времени.",
                "explanation": ("Подозрение на распыление паролей: неудачные входы как минимум в {peak} разных учётных записей "
                                "с одного IP в пределах {window} с (порог {threshold}). Пароли не журналируются, поэтому "
                                "распыление нельзя подтвердить."),
                "malicious": "Распыление паролей: небольшой набор паролей пробуется для многих учётных записей с одного источника.",
                "benign": [
                    "Общий NAT, VPN или прокси объединяет разных пользователей за одним адресом.",
                    "Сбой поставщика удостоверений или приложения вызывает ошибки у многих пользователей.",
                    "Санкционированная оценка защищённости.",
                ],
                "next_steps": ["Выясните, кому принадлежит адрес источника (NAT, VPN, прокси), и перечислите все затронутые учётные записи."],
            },
            "success_after_failures": {
                "name": "Успешный вход после серии неудач",
                "short": "Успех после неудач",
                "subtitle": "Неудачи → успех",
                "metric": "Предшествующих неудач",
                "description": "Успешный вход, которому предшествовали неудачные попытки с того же IP-адреса в ту же учётную запись.",
                "explanation": ("Подозрительный успешный вход после {peak} предшествующих неудач для той же пары IP/учётная запись "
                                "в пределах {window} с (порог {threshold})."),
                "malicious": "Подобранные или украденные учётные данные, после которых получен доступ.",
                "benign": [
                    "Владелец учётной записи исправил опечатку или вспомнил пароль.",
                    "Между попытками выполнен сброс пароля или обновление учётных данных.",
                    "Служба повторяла попытки, пока её учётные данные не обновили.",
                ],
                "next_steps": ["Проверьте сеанс после успешного входа на предмет необычной активности."],
            },
        },
        "consolidated": "Перекрывающиеся подходящие окна объединены.",
        "hypothesis": "Это гипотеза, требующая проверки аналитиком, а не доказательство компрометации.",
        "next_steps": [
            "Проверьте исходные журналы, точность часов, принадлежность учётной записи и была ли проверка санкционирована.",
            "Сопоставьте данные с записями MFA, конечных устройств и сеансов приложений из разрешённых внутренних источников.",
            "Уточните ситуацию у владельца учётной записи по принятой в организации процедуре; задокументируйте безобидные объяснения.",
            "Эскалируйте подтверждённые опасения по процедуре реагирования на инциденты. Этот инструмент ничего не блокирует.",
        ],
    },
}


def language(value) -> str:
    """Return a supported language code, defaulting to English."""
    return value if value in LANGUAGES else "en"


def rule_text(rule_id: str, lang: str = "en") -> dict:
    return GUIDANCE[language(lang)]["rules"][rule_id]


def explanation(alert: dict, lang: str = "en") -> str:
    """Localized explanation built from the alert's structured fields."""
    text = GUIDANCE[language(lang)]
    parts = [rule_text(alert["rule_id"], lang)["explanation"].format(
        peak=alert["peak_count"], window=alert["window_seconds"], threshold=alert["threshold"])]
    if alert["rule_id"] != "success_after_failures":
        parts.append(text["consolidated"])
    parts.append(text["hypothesis"])
    return " ".join(parts)


def next_steps(rule_id: str, lang: str = "en") -> list:
    return rule_text(rule_id, lang)["next_steps"] + GUIDANCE[language(lang)]["next_steps"]
