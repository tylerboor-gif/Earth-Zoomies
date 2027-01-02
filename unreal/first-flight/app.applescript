-- The app "Earth Zoomies Unreal". start.sh makes it on the Mac, and does all the work: this only asks and tells, in front of everything else.
on run
	set base to (POSIX path of (path to home folder)) & "EarthZoomiesUnreal/"
	set runner to "/bin/bash " & quoted form of (base & "start.sh")
	tell me to activate
	try
		do shell script "test -s " & quoted form of (base & "start.sh")
	on error
		display dialog "The game's folder, EarthZoomiesUnreal in your home folder, is missing or not complete." & return & return & "Please run start.sh from the newest download once more. It says how in READ ME.txt." buttons {"OK"} default button 1 with title "Earth Zoomies"
		return
	end try
	try
		set newer to do shell script (runner & " --newer")
		if (count of paragraphs of newer) is 1 then
			display dialog newer buttons {"OK"} default button 1 with title "Earth Zoomies"
		else if (count of paragraphs of newer) > 1 then
			set choice to button returned of (display dialog (paragraph 1 of newer) buttons {"Not now", "Install"} default button 2 with title "Earth Zoomies")
			if choice is "Install" then
				display notification "Unpacking. A Terminal window opens in a moment." with title "Earth Zoomies"
				do shell script (runner & " --install " & quoted form of (paragraph 2 of newer))
				return
			end if
		end if
		set outcome to do shell script (runner & " --ready")
		if outcome is "running" then
			set choice to button returned of (display dialog "Earth Zoomies is open already, or an earlier flight hangs without a window. Close it and open a new one?" buttons {"Leave it", "Close it"} default button 2 with title "Earth Zoomies")
			if choice is "Leave it" then return
			do shell script (runner & " --close")
			set outcome to do shell script (runner & " --ready")
		end if
		if outcome is "yes" then
			display notification "Opening. This can take a minute." with title "Earth Zoomies"
			do shell script (runner & " --fly > /dev/null 2>&1 &")
		end if
	on error problem
		tell me to activate
		display dialog problem buttons {"OK"} default button 1 with title "Earth Zoomies"
	end try
end run
