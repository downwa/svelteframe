<script lang="ts">
	import { Html, Text, Button } from 'svelte-email';
	export let user;
	export let verifyUrl;
	import { env } from '$env/dynamic/public';
	export let appName = env?.PUBLIC_APP_NAME || 'SvelteFrame';
</script>

<Html lang="en">
	<body>
		<Text>Hello {user.displayName},</Text>
		<Text
			>You have been signed up with {appName}. If you or your System Administrator didn't create
			this account, you can ignore this email. Otherwise, please confirm your email:</Text
		>
		<Button href={verifyUrl}>Verify Email Address</Button>
		<Text>This link expires in 5 days.</Text>
		<Text style="color: #666; font-size: 0.9em;">
			Email sent at: {new Date().toLocaleString('en-US', {
				timeZone: 'America/Anchorage',
				dateStyle: 'medium',
				timeStyle: 'long'
			})}
		</Text>
	</body>
</Html>
