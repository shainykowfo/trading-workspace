![Trading Workspace](docs/media/cover.webp)

# Trading Workspace

A trading journal for Windows and macOS that measures results in R and keeps the data on your computer. It holds your trades, your rules, and the days you broke them.

**[Download](https://github.com/shainykowfo/trading-workspace/releases/latest)** · Windows 10/11 · macOS 11 or newer · English and Russian · free, MIT

## Why it exists

Three questions matter after a trading week: did I follow my plan, what did breaking it cost, and is the sample large enough to judge the setup? Many online journals answer with dozens of charts and keep the data on their servers. This one shows a few numbers, and nothing leaves the computer unless you set that up.

## What it does

- **Results in R.** Win rate, profit factor, drawdown and an equity curve, filtered by market and period.
- **The cost of broken rules.** Trades that followed the plan and trades that did not are counted separately.
- **Sample counter.** It shows how many trades you still need before judging a setup.
- **Fast entry.** Paste a chart screenshot or a TradingView snapshot link, pick a side and an outcome, and save.
- **Calendar and day notes.** See green and red days at a glance and open any day's trades.
- **CSV import.** Reads the Tradovate performance report and files with similar columns.
- **Bar replay.** Step through one-minute bars with drawing tools. You bring your own data.
- **Separate journals.** Live and backtest results do not mix.
- **Version history.** With Git installed, every change is saved as a version you can return to.

![Trade list](docs/media/trades.webp)

![Results in R](docs/media/results.webp)

![Calendar](docs/media/calendar.webp)

The screenshots show generated demo trades.

## Install

**Windows.** Run `…-windows-x64-setup.exe` from [Releases](https://github.com/shainykowfo/trading-workspace/releases/latest). The installer is not code-signed, so SmartScreen may warn you: **More info → Run anyway**.

**macOS.** Open `…-macos-universal.dmg` and drag the app to Applications. The app is not notarized by Apple, so the first start is blocked. Open **System Settings → Privacy & Security** and choose **Open Anyway**. You do this once.

Then open **Setup** and **Risk Management** and write down your own rules. The defaults are placeholders.

### Updates

The app asks GitHub for a new version when it starts and every four hours. It downloads the update, checks its signature, and installs it when you quit, or right away if you press **Update**. The button is in the title bar.

## Your data

Trades are stored in the app's local database. A readable copy with full history is written to `Documents/Trading Journal Data` if Git is installed. **Settings → Download ZIP** exports everything as JSON, Markdown and WebP.

Sync between devices is optional. It uses a private GitHub repository that you create, with a token that only has access to that repository. There is no account, no server of mine and no telemetry. The only request the app makes on its own is the update check.

### Your own defaults

Put a `profile.json` into `Documents/Trading Journal Data` to replace the built-in defaults. All fields are optional:

```json
{
  "lang": "en",
  "dataRepo": "you/private-journal-data",
  "checklist": ["Context is clear", "Stop and target are set"],
  "tags": { "setup": ["Breakout"], "mistakes": [], "violations": [], "emotions": [], "keyLevel": [], "trigger": [], "target": [], "skipReasons": [] }
}
```

With `dataRepo` the backup is pushed to that repository through your own Git and [GitHub CLI](https://cli.github.com) sign-in. The app refuses to push if the repository is not private. Restart the app after you change the file.

### Bar data for Replay

No market data is included, because exchanges and data vendors license it. If you have one-minute bars as a Parquet file, convert them:

```powershell
uv run --with pyarrow --with pandas python scripts/replay-convert.py bars.parquet "$HOME\Documents\Trading Journal Data\replay\NQ"
```

## Build from source

You need Node.js 22 or newer, and Rust (stable). On Windows, add the Microsoft C++ Build Tools; on macOS, the Xcode Command Line Tools.

```powershell
git clone https://github.com/shainykowfo/trading-workspace.git
cd trading-workspace
npm ci
npm run dev          # in the browser
npm test
npx tauri build      # desktop installer
```

## How it is built

React 19, TypeScript and Tailwind CSS, with Dexie on top of IndexedDB. The desktop shell is Tauri 2 (Rust). Charts use [Lightweight Charts](https://github.com/tradingview/lightweight-charts) by TradingView.

## Not financial advice

Trading Workspace records and counts what you enter. It gives no recommendations and does not place orders. Trading futures and other leveraged products can lose more than your deposit. The project is not affiliated with TradingView, Tradovate or any broker.

## License

[MIT](LICENSE). Third-party components are listed in [THIRD_PARTY.md](THIRD_PARTY.md).
