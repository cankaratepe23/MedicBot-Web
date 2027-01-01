import { Box, createTheme, CssBaseline, Stack, TextField, ThemeProvider, ToggleButton, Typography, debounce, Select, MenuItem, Menu, SelectChangeEvent, IconButton, Snackbar, Alert } from '@mui/material';
import { grey } from '@mui/material/colors';
import ClearIcon from '@mui/icons-material/Clear';
import { Paid } from '@mui/icons-material';
import AudioTable from './AudioTable';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiUrl, loginPath } from './Properties';

import bgImg from './img/12-Dark.webp';

export const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: {
      main: grey[900],
      light: grey[100],
      dark: '#424242CC',
    },
    text: {
      primary: '#EEE',
    }
  },
  typography: {
    'fontFamily': "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen','Ubuntu', 'Cantarell', 'Fira Sans', 'Droid Sans', 'Helvetica Neue',sans-serif",
    h1: {
      'fontSize': '3rem',
      '@media (max-width:600px)': {
        'fontSize': '2rem'
      }
    },
    h2: {
      'fontSize': '1.75rem',
      'fontWeight': 400
    }
  },
  components: {
    MuiButton: {
      styleOverrides: {
        root: {
          color: '#EEE',
          textTransform: 'unset',
          borderRadius: 0,
          fontSize: '1rem',
          fontWeight: 200
        }
      },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          padding: 6
        }
      }
    },
    MuiButtonGroup: {
      styleOverrides: {
        firstButton: {
          border: 'none'
        },
        lastButton: {
          border: 'none'
        }
      }
    }
  },
});

function App() {
  const soundboardMode = useRef(false);
  const [soundboardModeVisual, setSoundboardModeVisual] = useState(false);

  const guildId = useRef('463052720509812736');
  const [guildIdVisual, setGuildIdVisual] = useState('463052720509812736');

  const [searchQuery, setSearchQuery] = useState('');
  const [searchFieldText, setSearchFieldText] = useState('');

  const [userBalance, setUserBalance] = useState(0);

  const [notice, setNotice] = useState<{ text: string; severity: 'success' | 'error' } | null>(null);

  const refreshBalance = useCallback(async () => {
    try {
      const response = await fetch(apiUrl + 'User/@me/Balance', { credentials: 'include' });
      const balance = Number(await response.text());
      if (response.ok && !isNaN(balance)) {
        setUserBalance(balance);
      }
    } catch {
      // Keep showing the last known balance.
    }
  }, []);

  useEffect(() => { refreshBalance(); }, [refreshBalance]);

  // Returns the price of a sound that was played in Discord, and null if nothing was charged.
  const handleClick = useCallback(async (trackId: string, isRightClick: boolean): Promise<number | null> => {
    const request = async (path: string) => {
      const response = await fetch(apiUrl + path, { credentials: 'include' });
      if (response.status === 401) {
        window.location.href = (apiUrl + loginPath);
        return null;
      }
      if (!response.ok) {
        throw new Error(await response.text() || `MedicBot answered with an error (${response.status}).`);
      }
      return response;
    };

    try {
      if (isRightClick) {
        const response = await request(`Audio/${trackId}/ShareToken`);
        if (response) {
          const shareUrl = `${window.location.origin}/Audio/${trackId}?token=${await response.text()}`;
          await navigator.clipboard.writeText(shareUrl);
          setNotice({ text: 'Link copied. Anyone can open it for 7 days.', severity: 'success' });
        }
        return null;
      }

      if (soundboardMode.current) {
        const response = await request(`Audio/${trackId}`);
        if (response) {
          const blobUrl = window.URL.createObjectURL(await response.blob());
          const audio = new Audio(blobUrl);
          audio.onended = () => window.URL.revokeObjectURL(blobUrl);
          await audio.play();
        }
        return null;
      }

      const response = await request(`Audio/Play/${guildId.current}?` + new URLSearchParams({
        audioNameOrId: trackId,
        searchById: "true"
      }));
      if (!response) {
        return null;
      }
      const price = Number(await response.text());
      // Ask the bot instead of subtracting: some accounts play for free, and time in voice earns points.
      refreshBalance();
      return isNaN(price) ? null : price;
    } catch (error) {
      // fetch() throws a TypeError when there is no answer at all.
      const text = error instanceof TypeError ? "Can't reach MedicBot. Try again in a moment." : (error as Error).message;
      setNotice({ text, severity: 'error' });
      return null;
    }
  }, [refreshBalance]);

  const handleSearchInputChaned = useMemo(
    () =>
      debounce((value: string) => {
        setSearchQuery(value)
      }, 100),
    []
  );

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box sx={{
        backgroundImage: `url(${bgImg})`,
        backgroundSize: 'contain',
        minHeight: '500vh'
      }}>
        <Stack justifyContent='center' spacing={2} p={2}>
          <Stack direction={{ xs: 'column', md: 'row'}} spacing={{ xs: 1, md: 3 }} alignItems={{ xs: 'inherit', md: 'center'}}>
              <Typography variant='h1' align='left' sx={{ minWidth: { xs: '100%', md: 'fit-content' } }}>MedicBot Entries</Typography>
              <TextField
                id='search-box'
                label='Search for an audio track...'
                variant='outlined'
                fullWidth
                value={searchFieldText}
                onChange={e => {
                  setSearchFieldText(e.target.value);
                  handleSearchInputChaned(e.target.value);
                }}
                slotProps={{
                  input: {
                    endAdornment: (<IconButton onClick={e => { setSearchFieldText(''); handleSearchInputChaned(''); }}><ClearIcon /></IconButton>)
                  }
                }}
              />
              <Select
                value={guildIdVisual}
                label='Guild'
                onChange={(e: SelectChangeEvent) => {
                  guildId.current = e.target.value;
                  setGuildIdVisual(e.target.value);
                }}>
                <MenuItem value={'463052720509812736'}>Çomaristan</MenuItem>
                <MenuItem value={'843472529938841630'}>Apex</MenuItem>
              </Select>
              <ToggleButton
                value="check"
                selected={soundboardModeVisual}
                onChange={() => {
                  soundboardMode.current = !soundboardMode.current;
                  setSoundboardModeVisual(!soundboardModeVisual);
                }}
                color='warning'>
                Soundboard Mode
              </ToggleButton>
              <Stack direction='row' alignItems='center' spacing={0.5}>
                <Typography variant='h2' paddingBottom={0.3}>
                  {userBalance}
                </Typography>
                <Paid sx={{ fontSize: '2rem', color: 'gold' }}/>
              </Stack>
          </Stack>
          <AudioTable clickCallback={handleClick} query={searchQuery} />
        </Stack>
        <Snackbar
          key={notice?.text}
          open={notice !== null}
          autoHideDuration={5000}
          onClose={(_, reason) => { if (reason !== 'clickaway') setNotice(null); }}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
          {notice ? <Alert variant='filled' severity={notice.severity} onClose={() => setNotice(null)}>{notice.text}</Alert> : undefined}
        </Snackbar>
      </Box>
    </ThemeProvider>
  );
}

export default App;
